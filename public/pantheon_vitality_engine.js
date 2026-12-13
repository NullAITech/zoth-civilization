'use strict';
/**
 * pantheon_vitality_engine.js — pure, tested builder for the PANTHEON
 * VITALITY MATRIX (read-only). Computed from ONE /api/status snapshot.
 * Zero writes, zero egress.
 *
 * The pantheon-activity board already extracts every agent's running
 * telemetry, but surfaces only stateClass/action/tool + recency — the
 * per-agent initiative, prana and meditation-freshness that drive
 * "who should rest" are dropped. This engine fuses those into a single
 * 0-100 composite VITALITY score per agent, flags low-prana / stale-meditation
 * agents as NEEDS REST, and ranks the roster by who most needs attention.
 *
 * Weights (out of 100):
 *   initiative   40%  — drive toward the next step
 *   prana        30%  — energy reserve (low => needs rest)
 *   seniority    15%  — experience bonus (soft, 0-100 normalised to 40 cap)
 *   freshness    15%  — recency + meditation recency (bounded)
 */

/** Numeric / array guards. */
function num(x) { const n = Number(x); return Number.isFinite(n) ? n : 0; }
function asList(x) { return Array.isArray(x) ? x : []; }
function clip(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }

/** Panther thresholds for "needs rest" (exported for tests). */
const PRANA_REST_THRESHOLD = 40;        // prana below this => needs rest
const MEDITATION_STALE_MS = 2 * 60 * 60 * 1000; // 2h since last adytum => stale
const FRESH_ACTIVITY_MS = 5 * 60 * 1000;        // recency = 100 within 5m

/**
 * Composite vitality 0-100 for one agent row (output of the activity engine).
 * initiative/prana/seniority are already 0-100 or small ints.
 */
function vitalityScore(r, nowMs) {
  const init = clip(num(r.initiative), 0, 100);
  const prana = clip(num(r.prana), 0, 100);
  const sen = clip(num(r.seniority), 0, 100);
  const activeAge = Math.max(0, nowMs - num(r.lastActiveMs || r.lastActiveMs));
  const adytumAge = Math.max(0, (num(r.lastAdytum) ? nowMs - num(r.lastAdytum) : Infinity));

  // freshness 0-100: 100 when active <=5m ago, decays to 0 by ~1h; plus a
  // meditation-fresh bonus (recency of last sitting) capped contribution.
  const actW = 1 - Math.min(1, activeAge / (60 * 60 * 1000));     // decays over 1h
  const medW = 1 - Math.min(1, adytumAge / (6 * 60 * 60 * 1000)); // decays over 6h
  const freshness = clip(Math.round(100 * (0.75 * actW + 0.25 * medW)), 0, 100);

  const score = 0.40 * init + 0.30 * prana + 0.15 * Math.min(40, sen) + 0.15 * freshness;
  return Math.max(0, Math.min(100, Math.round(score)));
}

/**
 * Is the agent flagged "needs rest"? Low prana, or stale meditation
 * (no sitting in 2h+) while not actively idling.
 */
function needsRest(r, nowMs) {
  const prana = clip(num(r.prana), 0, 100);
  if (prana < PRANA_REST_THRESHOLD) return true;
  const adytum = num(r.lastAdytum);
  if (!adytum) return true; // never meditated => rest signal
  const adytumAge = nowMs - adytum;
  // stale meditation only counts if the agent is otherwise engaged (not idle).
  if (adytumAge > MEDITATION_STALE_MS && r.stateClass !== 'idle') return true;
  return false;
}

function restReason(r, nowMs) {
  const prana = clip(num(r.prana), 0, 100);
  const reasons = [];
  if (prana < PRANA_REST_THRESHOLD) reasons.push('prana ' + prana + '/100');
  const adytum = num(r.lastAdytum);
  if (adytum && (nowMs - adytum) > MEDITATION_STALE_MS) reasons.push('meditation ' + Math.round((nowMs - adytum) / 60000) + 'm ago');
  if (!adytum) reasons.push('no sitting on record');
  return reasons.join(', ') || '';
}

/**
 * Build the full vitality matrix from a snapshot. Mirrors the activity
 * engine's snapshot handling so the two boards agree on every agent row.
 * @returns {object} { generatedAt, generatedMs, totals, agents }
 */
function buildPantheonVitality(snap, nowMs) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  // Reuse the activity board's exact per-agent field extraction.
  const activity = (() => {
    try { return require('./pantheon_activity_engine.js').buildPantheonActivity(snap, now); }
    catch (e) { return null; }
  })();

  const rows = activity && Array.isArray(activity.agents) ? activity.agents : [];
  const scored = rows.map(r => {
    const vitality = vitalityScore(r, now);
    const rest = needsRest(r, now);
    return {
      id: r.id, name: r.name, cadre: r.cadre, color: r.color,
      stateClass: r.stateClass, state: r.state || '',
      action: r.action || '', tool: r.tool || '',
      initiative: clip(num(r.initiative), 0, 100),
      prana: clip(num(r.prana), 0, 100),
      seniority: num(r.seniority),
      lastAdytum: num(r.lastAdytum),
      lastActiveLabel: r.lastActiveLabel || '',
      vitality,
      band: vitality >= 75 ? 'THRIVING' : vitality >= 50 ? 'STEADY' : vitality >= 30 ? 'FLAGGING' : 'EXHAUSTED',
      needsRest: rest,
      restReason: rest ? restReason(r, now) : ''
    };
  });

  // Least vital first => "needs attention" ordering.
  scored.sort((a, b) => a.vitality - b.vitality);

  const needing = scored.filter(r => r.needsRest);
  const vSum = scored.reduce((s, r) => s + r.vitality, 0);
  const avg = scored.length ? Math.round(vSum / scored.length) : 0;

  return {
    generatedAt: new Date(now).toISOString(),
    generatedMs: now,
    totals: {
      count: scored.length,
      avgVitality: avg,
      thriving: scored.filter(r => r.band === 'THRIVING').length,
      flagging: scored.filter(r => r.band === 'FLAGGING' || r.band === 'EXHAUSTED').length,
      needsRest: needing.length
    },
    agents: scored
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    buildPantheonVitality, vitalityScore, needsRest, restReason,
    PRANA_REST_THRESHOLD, MEDITATION_STALE_MS, FRESH_ACTIVITY_MS
  };
}
