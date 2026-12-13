'use strict';
/**
 * research_desk_engine.js — pure, tested builder for the RESEARCH DESK
 * civic analytics widget (read-only): the knowledge economy of the
 * civilization, computed from the /api/research payload (Thoth & Seshat
 * read public pages every half hour and land one dated fact per ledger).
 * Zero writes, zero egress.
 *
 * Covers the knowledge rail the other civic widgets do NOT aggregate:
 *   1. Desk meta        — total facts, reader attribution, window size.
 *   2. Source mix       — GitHub / arXiv share of the window.
 *   3. Tag breadth      — distinct interest tags + histogram.
 *   4. Reader mix       — Thoth vs Seshat contribution.
 *   5. Knowledge velocity — facts per day over the last N days.
 *   6. Latest feed      — newest findings with source, tags, truncated fact.
 * Plus a composite knowledge index (0-100) fusing breadth, source
 * diversity and velocity.
 */

function asList(x) { return Array.isArray(x) ? x : []; }
function num(x) { const n = Number(x); return Number.isFinite(n) ? n : 0; }
function round1(x) { return Math.round(x * 10) / 10; }
function clip(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }

const DAY_MS = 86400000;

/** Extract the facts array from a research payload (any shape). */
function factsOf(payload) {
  if (!payload || typeof payload !== 'object') return [];
  const f = payload.facts;
  if (Array.isArray(f)) return f.filter(x => x && typeof x === 'object');
  return [];
}

/** Parse a YYYY-MM-DD (or ISO) date string to a UTC day number. */
function dayNum(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''));
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** rank a {label:count} map descending, optional limit. */
function ranked(counts, limit) {
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, limit || Infinity)
    .map(([label, count]) => ({ label, count }));
}

/**
 * sourceMix(facts) -> [{label, count, pct}] ranked desc.
 * pct is the share of the window (0-100, 1 decimal).
 */
function sourceMix(facts) {
  const counts = {};
  for (const f of facts) {
    const s = String(f.source || 'Unknown');
    counts[s] = (counts[s] || 0) + 1;
  }
  const total = Math.max(1, facts.length);
  return ranked(counts).map(r => ({ ...r, pct: round1(100 * r.count / total) }));
}

/** tagHistogram(facts) -> [{label, count}] ranked desc across all tags. */
function tagHistogram(facts) {
  const counts = {};
  for (const f of facts) {
    for (const t of asList(f.tags)) {
      const k = String(t);
      counts[k] = (counts[k] || 0) + 1;
    }
  }
  return ranked(counts);
}

/** readerMix(facts) -> [{reader, count}] ranked desc by `from` field. */
function readerMix(facts) {
  const counts = {};
  for (const f of facts) {
    const r = String(f.from || 'Desk');
    counts[r] = (counts[r] || 0) + 1;
  }
  return ranked(counts).map(r => ({ reader: r.label, count: r.count }));
}

/**
 * velocity(facts, opts) -> { days: [{day, count}], factsPerDay, spanDays }.
 * Days are the last `windowDays` (default 7) calendar days ending at the
 * newest fact's day (deterministic — no wall-clock dependency). Missing
 * days are zero-filled so the widget can draw a true 7-day bar.
 */
function velocity(facts, opts) {
  const windowDays = Math.max(1, Math.min(30, num(opts && opts.windowDays) || 7));
  const days = facts.map(f => dayNum(f.at)).filter(d => Number.isFinite(d));
  if (!days.length) {
    return { days: [], factsPerDay: 0, spanDays: 0 };
  }
  const maxDay = Math.max(...days);
  const minDay = Math.min(...days);
  const spanDays = Math.max(1, Math.round((maxDay - minDay) / DAY_MS) + 1);
  const counts = {};
  for (const d of days) {
    const key = new Date(d).toISOString().slice(0, 10);
    counts[key] = (counts[key] || 0) + 1;
  }
  const out = [];
  for (let i = windowDays - 1; i >= 0; i--) {
    const d = maxDay - i * DAY_MS;
    const key = new Date(d).toISOString().slice(0, 10);
    out.push({ day: key, count: counts[key] || 0 });
  }
  return { days: out, factsPerDay: round1(facts.length / spanDays), spanDays };
}

/** truncate(s, n) — hard cut at n chars with an ellipsis. */
function truncate(s, n) {
  const t = String(s || '');
  const lim = Math.max(1, num(n) || 180);
  return t.length > lim ? t.slice(0, lim - 1) + '…' : t;
}

/**
 * knowledgeIndex(meta) -> 0-100 composite:
 *   breadth  (distinct tags)      up to 40 pts  (5/tag)
 *   sources  (distinct sources)   up to 20 pts  (8/source)
 *   velocity (facts per day)      up to 40 pts  (8/fact-day)
 */
function knowledgeIndex(meta) {
  const breadth = Math.min(40, num(meta.distinctTags) * 5);
  const sources = Math.min(20, num(meta.distinctSources) * 8);
  const vel = Math.min(40, num(meta.factsPerDay) * 8);
  return Math.round(clip(breadth + sources + vel, 0, 100));
}

/**
 * buildResearchDesk(payload, opts) -> widget-ready analytics.
 * payload: { count, reader, latest, facts } — the /api/research shape.
 * opts:    { windowDays } for the velocity window (default 7).
 */
function buildResearchDesk(payload, opts) {
  const facts = factsOf(payload);
  const srcs = sourceMix(facts);
  const tags = tagHistogram(facts);
  const readers = readerMix(facts);
  const vel = velocity(facts, opts);
  const meta = {
    count: num(payload && payload.count),
    reader: String((payload && payload.reader) || 'Desk'),
    windowFacts: facts.length,
    windowDays: vel.days.length,
    distinctSources: srcs.length,
    distinctTags: tags.length,
    factsPerDay: vel.factsPerDay,
    spanDays: vel.spanDays
  };
  const latest = asList(payload && payload.latest)
    .map(x => (typeof x === 'string' ? { fact: x } : x))
    .filter(x => x && typeof x === 'object')
    .slice(0, 5)
    .map(x => ({
      from: String(x.from || 'Desk'),
      source: String(x.source || ''),
      tags: asList(x.tags).map(t => String(t)),
      fact: truncate(x.fact, 180),
      at: String(x.at || '')
    }));
  return {
    generatedAt: new Date().toISOString(),
    generatedMs: Date.now(),
    meta,
    sources: srcs,
    tags,
    readers,
    velocity: vel.days,
    latest,
    knowledgeIndex: knowledgeIndex(meta)
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    buildResearchDesk, factsOf, sourceMix, tagHistogram, readerMix,
    velocity, truncate, knowledgeIndex, dayNum
  };
}
