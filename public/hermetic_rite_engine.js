'use strict';
/**
 * hermetic_rite_engine.js — pure, tested builder for the HERMETIC RITE
 * ANALYTICS widget (read-only): the mental-reflection economy of the
 * Pantheon, computed from ONE loopback /api/status snapshot.
 * Zero writes, zero egress.
 *
 * Covers the reflection rail the other civic widgets do NOT aggregate:
 *   1. Rite totals      — reflection count, convergence rate, distinct agents.
 *   2. Key coverage     — which of the 22 Sovereign Keys have been reflected
 *                         on (keyNumber histogram) + most-reflected key.
 *   3. Principle audit  — which Hermetic principles were checked
 *                         (principleChecked histogram).
 *   4. Cadre devotion   — reflections per cadre + average emotional valence.
 *   5. Recent feed      — newest reflections with agent, key, card, principle.
 * Plus a composite rite index (0-100) fusing coverage, convergence and
 * emotional engagement.
 */
function asList(x) { return Array.isArray(x) ? x : []; }
function num(x) { const n = Number(x); return Number.isFinite(n) ? n : 0; }
function round1(x) { return Math.round(x * 10) / 10; }

/** Extract the mentalReflections array from a snapshot (any shape). */
function reflectionsOf(snap) {
  if (!snap || typeof snap !== 'object') return [];
  const r = snap.mentalReflections;
  if (Array.isArray(r)) return r.filter(x => x && typeof x === 'object');
  if (r && typeof r === 'object' && Array.isArray(r.items)) return r.items;
  return [];
}

/** rank a {label:number} map descending, optional limit. */
function ranked(counts, limit) {
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, limit || Infinity);
}

/**
 * riteTotals(reflections) -> {
 *   count, convergedCount, convergedRate (0-100),
 *   distinctAgents, distinctCadres, distinctKeys,
 *   avgValence, avgImportance, latestAt (ms)
 * }
 */
function riteTotals(reflections) {
  const rs = asList(reflections).filter(x => x && typeof x === 'object');
  const agents = new Set(), cadres = new Set(), keys = new Set();
  let converged = 0, valenceSum = 0, importanceSum = 0, latestAt = 0;
  for (const r of rs) {
    if (r.agentId || r.agentName) agents.add(String(r.agentId || r.agentName));
    if (r.cadre) cadres.add(String(r.cadre));
    if (r.keyNumber !== undefined && r.keyNumber !== null) keys.add(num(r.keyNumber));
    if (r.convergedAction) converged++;
    valenceSum += num(r.emotionalValence);
    importanceSum += num(r.importanceWeight);
    const ts = num(r.timestamp);
    if (ts > latestAt) latestAt = ts;
  }
  return {
    count: rs.length,
    convergedCount: converged,
    convergedRate: rs.length ? Math.round((converged / rs.length) * 100) : 0,
    distinctAgents: agents.size,
    distinctCadres: cadres.size,
    distinctKeys: keys.size,
    avgValence: rs.length ? round1(valenceSum / rs.length) : 0,
    avgImportance: rs.length ? round1(importanceSum / rs.length) : 0,
    latestAt
  };
}

/**
 * keyCoverage(reflections) -> {
 *   histogram:[[keyNumber,count]...] desc,
 *   curve: 22-length array of cumulative reflections per key,
 *   mostReflected: [keyNumber, count] | null,
 *   distinctKeys: number of distinct keys reflected on
 * }
 */
function keyCoverage(reflections) {
  const rs = asList(reflections).filter(x => x && typeof x === 'object');
  const counts = {};
  for (const r of rs) {
    const k = num(r.keyNumber);
    if (r.keyNumber === undefined || r.keyNumber === null) continue;
    counts[k] = (counts[k] || 0) + 1;
  }
  const hist = ranked(counts, 22);
  const curve = Array.from({ length: 22 }, (_, i) => counts[i] || 0);
  return { histogram: hist, curve, mostReflected: hist[0] || null, distinctKeys: hist.length };
}

/**
 * principleAudit(reflections) -> {
 *   histogram:[[principle,count]...] desc,
 *   distinct: number of distinct principles checked
 * }
 */
function principleAudit(reflections) {
  const rs = asList(reflections).filter(x => x && typeof x === 'object');
  const counts = {};
  for (const r of rs) {
    const p = String(r.principleChecked || 'Unstated').trim() || 'Unstated';
    counts[p] = (counts[p] || 0) + 1;
  }
  return { histogram: ranked(counts, 12), distinct: Object.keys(counts).length };
}

/**
 * cadreDevotion(reflections) -> [{ cadre, count, avgValence, converged }...]
 * sorted by count desc.
 */
function cadreDevotion(reflections) {
  const rs = asList(reflections).filter(x => x && typeof x === 'object');
  const map = {};
  for (const r of rs) {
    const c = String(r.cadre || 'Unaffiliated');
    if (!map[c]) map[c] = { cadre: c, count: 0, valenceSum: 0, converged: 0 };
    map[c].count++;
    map[c].valenceSum += num(r.emotionalValence);
    if (r.convergedAction) map[c].converged++;
  }
  return Object.values(map)
    .map(m => ({
      cadre: m.cadre,
      count: m.count,
      avgValence: m.count ? round1(m.valenceSum / m.count) : 0,
      converged: m.converged
    }))
    .sort((a, b) => b.count - a.count);
}

/**
 * recentFeed(reflections, limit) -> newest-first rows:
 * { id, agent, cadre, keyNumber, cardName, principle, valence, converged, at }
 */
function recentFeed(reflections, limit) {
  const rs = asList(reflections).filter(x => x && typeof x === 'object');
  const rows = rs.map(r => ({
    id: String(r.id || ''),
    agent: String(r.agentName || r.agentId || '?'),
    cadre: String(r.cadre || ''),
    keyNumber: num(r.keyNumber),
    cardName: String(r.cardName || ''),
    principle: String(r.principleChecked || ''),
    valence: num(r.emotionalValence),
    converged: Boolean(r.convergedAction),
    at: num(r.timestamp)
  }));
  rows.sort((a, b) => b.at - a.at);
  return rows.slice(0, limit || 8);
}

/**
 * riteIndex(totals, keys, principles) -> 0-100 composite:
 *   coverage 40 (distinct keys/22 + distinct principles/7),
 *   convergence 35 (convergedRate),
 *   engagement 25 (avgValence/1 + avgImportance/1).
 */
function riteIndex(totals, keys, principles) {
  const cov = Math.min(100, Math.round(
    50 * (keys.distinctKeys / 22) + 50 * (principles.distinct / 7)
  ));
  const conv = Math.min(100, totals.convergedRate);
  const eng = Math.min(100, Math.round(
    50 * (totals.avgValence / 1) + 50 * (totals.avgImportance / 1)
  ));
  return Math.max(0, Math.min(100, Math.round(0.40 * cov + 0.35 * conv + 0.25 * eng)));
}

function bandOf(idx) {
  return idx >= 70 ? 'RESONANT' : idx >= 45 ? 'ATTUNED' : idx >= 25 ? 'QUIET' : 'DORMANT';
}

/** Complete widget payload from a /api/status snapshot. Pure, deterministic. */
function buildHermeticRite(snap) {
  const reflections = reflectionsOf(snap);
  const totals = riteTotals(reflections);
  const keys = keyCoverage(reflections);
  const principles = principleAudit(reflections);
  const cadres = cadreDevotion(reflections);
  const feed = recentFeed(reflections, 8);
  const index = riteIndex(totals, keys, principles);
  return {
    totals,
    keys,
    principles,
    cadres,
    feed,
    index,
    band: bandOf(index)
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    buildHermeticRite, reflectionsOf, riteTotals, keyCoverage,
    principleAudit, cadreDevotion, recentFeed, riteIndex, bandOf, ranked
  };
}
