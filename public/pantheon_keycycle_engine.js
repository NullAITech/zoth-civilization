'use strict';
/**
 * pantheon_keycycle_engine.js — pure, tested builder for the SOVEREIGN
 * KEY-CYCLE & STEWARDSHIP widget (read-only). A distinct lens the execution-
 * activity, cohesion, vitality and progression boards do NOT provide: rather
 * than how agents ARE (state) or how far they have mastered the Keys, this
 * records WHERE each member currently stands on the 22-key Hermetic cycle
 * (their live adytumKey position) and WHICH sovereign building they steward,
 * fused with their primary craft-domain.
 *
 * Computed from ONE /api/status snapshot (the same 23-agent array the other
 * pantheon engines read). No new reads, no writes, no egress. Deterministic
 * for a fixed snapshot.
 *
 * The 22 Keys are indexed 0..21 (Key 0 = The Fool). We classify:
 *   - FRONTIER zone: key >= 15 — members pushing the outer cycle
 *   - GENESIS zone:  key <= 6  — members founding / retracing the cycle
 * Every value surfaces that current position live.
 */

function num(x) { const n = Number(x); return Number.isFinite(n) ? n : 0; }
function asList(x) { return Array.isArray(x) ? x : []; }
function round1(x) { return Math.round(x * 10) / 10; }

const TOTAL_KEYS = 22;        // Keys 0..21
const FRONTIER_AT = 15;       // key >= 15 => frontier/advance zone
const GENESIS_AT = 6;         // key <= 6  => genesis/founding zone

/** Cycle position of a key: 0..100 across the 22-key cycle. */
function cyclePoint(key) { return clipPct(Math.round((num(key) / (TOTAL_KEYS - 1)) * 100)); }
function clipPct(x) { return Math.max(0, Math.min(100, x)); }

/** One agent's stewardship row — pure data, no HTML. */
function memberRow(agent) {
  const id = String(agent.id || agent.name || '?');
  const name = String(agent.name || agent.id || '?');
  const key = Math.max(0, Math.floor(num(agent.adytumKey)));
  return {
    id,
    name,
    cadre: String(agent.cadre || 'Unaffiliated'),
    color: agent.color || '#8A8F98',
    role: String(agent.role || ''),
    state: String(agent.state || ''),
    key,
    keyLabel: 'Key ' + key,
    cyclePoint: cyclePoint(key),
    zone: key >= FRONTIER_AT ? 'frontier' : (key <= GENESIS_AT ? 'genesis' : 'mid'),
    building: String(agent.buildingAffinity || ''),
    craft: String(agent.primarySkill || agent.skills && agent.skills[0] || '')
  };
}

/** Aggregate one steward metric across a set of member rows. */
function stewardAggregate(rows) {
  const keys = rows.map(r => r.key);
  return {
    count: rows.length,
    avgKey: rows.length ? round1(keys.reduce((a, k) => a + k, 0) / rows.length) : 0,
    peakKey: rows.length ? Math.max(...keys) : 0,
    floorKey: rows.length ? Math.min(...keys) : 0,
    span: rows.length ? Math.max(...keys) - Math.min(...keys) : 0,
    frontier: rows.filter(r => r.zone === 'frontier').length,
    genesis: rows.filter(r => r.zone === 'genesis').length
  };
}

/** Cadre-level rollup: key-cycle standing + stewarded buildings + crafts. */
function cadreRollup(rows) {
  const map = {};
  for (const r of rows) {
    if (!map[r.cadre]) map[r.cadre] = { cadre: r.cadre, color: r.color, rows: [] };
    map[r.cadre].rows.push(r);
  }
  return Object.entries(map)
    .map(([cadre, g]) => {
      const agg = stewardAggregate(g.rows);
      const buildings = [...new Set(g.rows.map(r => r.building).filter(Boolean))];
      const crafts = [...new Set(g.rows.map(r => r.craft).filter(Boolean))];
      return {
        cadre, color: g.color, ...agg,
        stewardCount: buildings.length,
        buildings, crafts
      };
    })
    .sort((a, b) => (b.avgKey - a.avgKey) || (b.count - a.count));
}

/** Building stewardship: aggregate members by the sovereign building they hold. */
function stewardshipMap(rows) {
  const map = {};
  for (const r of rows) {
    if (!r.building) continue;
    if (!map[r.building]) map[r.building] = { building: r.building, members: [], cadres: new Set() };
    map[r.building].members.push(r);
    map[r.building].cadres.add(r.cadre);
  }
  return Object.values(map)
    .map(b => ({
      building: b.building,
      memberCount: b.members.length,
      cadres: [...b.cadres],
      cadresN: b.cadres.size,
      holders: b.members.map(m => ({ id: m.id, name: m.name, cadre: m.cadre, color: m.color }))
    }))
    .sort((a, b) => (b.memberCount - a.memberCount) || a.building.localeCompare(b.building));
}

/** Full key-cycle coverage: which of the 22 Keys are currently occupied by a member. */
function keyCoverage(rows) {
  return Array.from({ length: TOTAL_KEYS }, (_, key) => {
    const holders = rows.filter(r => r.key === key);
    return { key, keyLabel: 'Key ' + key, holderCount: holders.length,
             holders: holders.map(r => ({ id: r.id, name: r.name, cadre: r.cadre, color: r.color })) };
  });
}

/**
 * Complete Sovereign key-cycle & stewardship payload from a /api/status snapshot.
 * @returns {object} { generatedAt, generatedMs, totals, members[], cadres[],
 *                     keyCoverage[], frontier[], genesis[], stewardship[],
 *                     mostAdvanced, anchored, occupiedKeys }
 */
function buildKeycycle(snap) {
  const now = Date.now();
  const agents = asList(snap && snap.agents).filter(a => a && typeof a === 'object');
  const members = agents.map(a => memberRow(a));
  // Stable order (key desc, then id) so charts don't jump between polls.
  members.sort((a, b) => (b.key - a.key) || a.id.localeCompare(b.id));

  const coverage = keyCoverage(members);
  const occupiedKeys = coverage.filter(c => c.holderCount > 0);
  const frontier = members.filter(m => m.zone === 'frontier').slice()
    .sort((a, b) => (b.key - a.key) || (b.cadre.localeCompare(a.cadre)));
  const genesis = members.filter(m => m.zone === 'genesis').slice()
    .sort((a, b) => (a.key - b.key) || a.id.localeCompare(b.id));

  const steel = members.filter(r => r.zone === 'frontier').length;
  const steelR = members.length ? Math.round((steel / members.length) * 100) : 0;

  return {
    generatedAt: new Date(now).toISOString(),
    generatedMs: now,
    epochDay: num(snap && snap.state && snap.state.day),
    totals: {
      agents: members.length,
      cadres: new Set(members.map(m => m.cadre)).size,
      distinctKeys: occupiedKeys.length,
      occupiedKeys,
      spread: (() => {
        const ks = members.map(m => m.key);
        return members.length ? Math.max(...ks) - Math.min(...ks) : 0;
      })(),
      stewardedBuildings: stewardshipMap(members).length,
      frontier, frontierCount: frontier.length,
      genesisCount: genesis.length,
      frontierShare: steelR,
      avgKey: members.length ? round1(members.reduce((a, m) => a + m.key, 0) / members.length) : 0,
      peakKey: members.length ? Math.max(...members.map(m => m.key)) : 0,
      floorKey: members.length ? Math.min(...members.map(m => m.key)) : 0
    },
    members,
    cadres: cadreRollup(members),
    keyCoverage: coverage,
    frontier,
    genesis,
    stewardship: stewardshipMap(members),
    mostAdvanced: members.length ? members[0] : null,
    anchored: members.length ? members[members.length - 1] : null
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    buildKeycycle, memberRow, cadreRollup, stewardshipMap, keyCoverage,
    stewardAggregate, cyclePoint, TOTAL_KEYS, FRONTIER_AT, GENESIS_AT
  };
}
