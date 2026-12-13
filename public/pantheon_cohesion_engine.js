'use strict';
/**
 * pantheon_cohesion_engine.js — pure, tested builder for the PANTHEON
 * CADRE COHESION widget (read-only). An aggregate lens on the pantheon
 * that the per-agent EXECUTION-ACTIVITY board does NOT provide: group the
 * 23 agents by cadre and fuse their live telemetry (state class, initiative,
 * prana, seniority) into a per-cadre rollup plus a single 0-100 Cohesion
 * Index. Computed from ONE /api/status snapshot via the canonical activity
 * engine. Zero writes, zero egress.
 *
 * "Cadre cohesion" = how evenly a civilization's working energy is spread
 * across its disciplinary cadres and how engaged each cadre's members are.
 *   - breadth  — distinct cadres with engaged members / total cadres
 *   - balance  — inverse-HHI of member distribution across cadres (even = high)
 *   - morale   — normalized avg initiative * prana of the working core
 *   - cadres   — per-cadre rollup (count, engaged, workRatio, avg init/prana/seniority)
 * The index fuses all four.
 */

const { buildPantheonActivity } = require('./pantheon_activity_engine.js');

function num(x) { const n = Number(x); return Number.isFinite(n) ? n : 0; }
function clip(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
function round1(x) { return Math.round(x * 10) / 10; }

const ENGAGED = new Set(['working', 'focused']);

/**
 * Aggregate per-agent rows into a per-cadre rollup.
 * @param {Array} rows  agent rows from buildPantheonActivity (already carry
 *                      stateClass, initiative, prana, seniority, cadre).
 * @returns {Array}  [{ cadre, count, engaged, workRatio, avgInitiative,
 *                      avgPrana, avgSeniority, topContributor } ...] sorted
 *                      by count desc then engaged desc.
 */
function cadreRollup(rows) {
  const map = {};
  for (const r of rows) {
    const c = String(r.cadre || 'Unaffiliated');
    if (!map[c]) map[c] = { cadre: c, count: 0, engaged: 0, initSum: 0, pranaSum: 0, senSum: 0, top: '', topInit: -1 };
    const m = map[c];
    m.count++;
    if (ENGAGED.has(r.stateClass)) m.engaged++;
    m.initSum += num(r.initiative);
    m.pranaSum += num(r.prana);
    m.senSum += num(r.seniority);
    // top contributor = highest initiative among members
    if (num(r.initiative) > m.topInit) {
      m.topInit = num(r.initiative);
      m.top = String(r.name || r.id || '');
    }
  }
  return Object.values(map)
    .map(m => ({
      cadre: m.cadre,
      count: m.count,
      engaged: m.engaged,
      workRatio: m.count ? Math.round(100 * m.engaged / m.count) : 0,
      avgInitiative: m.count ? Math.round(m.initSum / m.count) : 0,
      avgPrana: m.count ? Math.round(m.pranaSum / m.count) : 0,
      avgSeniority: m.count ? round1(m.senSum / m.count) : 0,
      topContributor: m.top
    }))
    .sort((a, b) => (b.count - a.count) || (b.engaged - a.engaged));
}

/** Inverse-Herfindahl concentration over RAW agent rows: 1.0 = perfectly even,
 * near 0 = one cadre dominates. Counts members per cadre internally so callers
 * pass the same raw array everywhere. */
function balanceScore(rows) {
  const counts = {};
  for (const r of rows) {
    const k = String(r.cadre || 'Unaffiliated');
    counts[k] = (counts[k] || 0) + 1;
  }
  const dist = Object.values(counts);
  const totals = rows.length || 1;
  const n = dist.length;
  if (n < 2) return 0; // one or zero cadres => maximally concentrated / undefined
  const hhi = dist.reduce((acc, c) => acc + Math.pow(c / totals, 2), 0);
  // normalized inverse-HHI: (1 - HHI) * (n / (n - 1)) so a perfectly even
  // distribution of any size scores 1.0 and a single cadre scores 0.
  const norm = Math.min(1, Math.max(0, (1 - hhi) * (n / (n - 1))));
  return Math.round(norm * 100);
}

/**
 * Build the Cohesion Index (0-100) plus the per-cadre rollup.
 * @param {Array} rows  agent rows from buildPantheonActivity.
 * @returns {object}  { cohesion, bands, breadth, balance, morale, cadres }
 */
function buildCohesion(rows) {
  const all = rows || [];
  const cadres = cadreRollup(all);
  const engaged = all.filter(r => ENGAGED.has(r.stateClass));
  const total = all.length || 1;

  // breadth: distinct engaged cadres / distinct total cadres
  const cadresAll = new Set(all.map(r => String(r.cadre || 'Unaffiliated')));
  const cadresEngaged = new Set(engaged.map(r => String(r.cadre || 'Unaffiliated')));
  const breadth = cadresAll.size ? Math.round(100 * cadresEngaged.size / cadresAll.size) : 0;

  const balance = balanceScore(all);
  const moraleCore = engaged.length
    ? engaged.reduce((acc, r) => acc + num(r.initiative) * num(r.prana) / 100, 0) / engaged.length
    : 0;
  const morale = engaged.length ? Math.round(moraleCore) : 0; // avg (init*prana)/100, 0-100

  // weights: balance 40, breadth 25, morale 25, engagement-level floor 10
  const engagement = Math.round(100 * engaged.length / total);
  const cohesion = Math.max(0, Math.min(100, Math.round(
    0.40 * balance + 0.25 * breadth + 0.25 * morale + 0.10 * engagement
  )));

  const band = cohesion >= 70 ? 'COHESIVE' : cohesion >= 45 ? 'STABLE' : cohesion >= 25 ? 'FRACTURED' : 'DISPERSED';
  return { cohesion, band, breadth, balance, morale, engagement, cadres };
}

/**
 * Complete widget payload from a /api/status snapshot. Pure, deterministic.
 * @param {object|null} snap  the engine snapshot.
 * @param {number} [nowMs]    deterministic clock for tests.
 * @returns {object}  { generatedAt, generatedMs, cohesion, band, breadth,
 *                      balance, morale, engagement, cadres[], totals }
 */
function buildPantheonCohesion(snap, nowMs) {
  const board = buildPantheonActivity(snap, nowMs);
  const rows = board.agents || [];
  const c = buildCohesion(rows);
  // carry each cadre's live color out of the board rows into the rollup
  const colorByCadre = {};
  for (const r of rows) colorByCadre[r.cadre || 'Unaffiliated'] = r.color || null;
  const cadres = c.cadres.map(k => Object.assign({}, k, { color: colorByCadre[k.cadre] || null }));
  return {
    generatedAt: board.generatedAt,
    generatedMs: board.generatedMs,
    cohesion: c.cohesion,
    band: c.band,
    breadth: c.breadth,
    balance: c.balance,
    morale: c.morale,
    engagement: c.engagement,
    cadres,
    totals: {
      agents: rows.length,
      engaged: rows.filter(r => ENGAGED.has(r.stateClass)).length,
      cadres: c.cadres.length
    }
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { buildPantheonCohesion, buildCohesion, cadreRollup, balanceScore };
}
