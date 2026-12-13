'use strict';
/**
 * pantheon_timeline_engine.js — pure, tested builder for the PANTHEON
 * AGENT TIMELINE widget (read-only). A per-agent PROGRESSION lens that
 * the execution-activity, cohesion and vitality boards do NOT provide:
 * how far each member has journeyed through the Sovereign Key-cycle.
 *
 * Computed from ONE /api/status snapshot. Directly mints every member's
 * canon progression signals into an ordered timeline:
 *   - sovereign keys mastered (adytumGrasp: understood key-numbers)
 *   - meditative sits (meditationPractice.sits + slot depth)
 *   - mental-reflection cycle count (lastMentalReflection.cycleCount)
 *   - seniority level, operational epoch (observationalCycle phase)
 *   - epoch completion estimate (converged/current cycle)
 * Zero writes, zero egress. Deterministic given a fixed `nowMs`.
 */

function num(x) { const n = Number(x); return Number.isFinite(n) ? n : 0; }
function asList(x) { return Array.isArray(x) ? x : []; }
function clip(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
function round1(x) { return Math.round(x * 10) / 10; }

/** Sovereign progression: how many of the 22 keys are understood & at what depth. */
function sovereignProgress(agent) {
  const grasp = (agent && typeof agent.adytumGrasp === 'object') ? agent.adytumGrasp : null;
  const entries = grasp ? Object.entries(grasp) : [];
  const understood = entries.filter(([, v]) => v && v.understood === true).length;
  const at = entries
    .map(([, v]) => (v && v.at ? num(v.at) : 0))
    .filter(x => x > 0);
  const lastAt = at.length ? Math.max(...at) : 0;
  return { mastered: understood, depth: entries.length, lastMasteredAt: lastAt };
}

/** Meditative continuity: total sits + distinct slots used + last sit freshness. */
function meditationContinuity(agent) {
  const mp = (agent && typeof agent.meditationPractice === 'object') ? agent.meditationPractice : {};
  const sits = num(mp.sits);
  const slots = asList(mp.slots);
  const slotDepth = slots.length;
  const lastSit = num(agent.lastAdytumMeditation);
  return { sits, slotDepth, lastSit };
}

/** One agent's timeline row — pure data, no HTML. */
function agentRow(agent, nowMs) {
  const id = String(agent.id || agent.name || '?');
  const name = String(agent.name || agent.id || '?');
  const cadre = String(agent.cadre || 'Unaffiliated');
  const prog = sovereignProgress(agent);
  const med = meditationContinuity(agent);

  const reflection = (agent.lastMentalReflection && typeof agent.lastMentalReflection === 'object')
    ? agent.lastMentalReflection : {};
  const cycleCount = num(reflection.cycleCount);

  const epoch = (agent.observationalCycle && typeof agent.observationalCycle === 'object')
    ? agent.observationalCycle : {};
  const phase = String(epoch.phaseName || epoch.phase || 'observing');
  const converged = Boolean(epoch.convergedAction);

  const seniority = num(agent.seniorityLevel);
  const lastSignalMs = Math.max(prog.lastMasteredAt, med.lastSit, num(reflection.at));
  const lastSignal = lastSignalMs ? (nowMs - lastSignalMs) : 0;

  // Epoch completion %: deepest masteries + current cycle recency as progress proxy.
  const epochProgress = clip(Math.round(
    0.7 * (prog.mastered / 22) * 100 +
    0.3 * (1 - Math.min(1, lastSignal / (24 * 3600 * 1000))) * 100
  ), 0, 100);

  return {
    id, name, cadre, color: agent.color || '#8A8F98',
    role: String(agent.role || ''),
    seniority,
    state: String(agent.state || ''),
    epochPhase: phase,
    epochConverged: converged,
    epochProgress,
    cycleCount,
    sovereignMastered: prog.mastered,
    sovereignDepth: prog.depth,
    lastMasteredAt: prog.lastMasteredAt,
    medSits: med.sits,
    medSlotDepth: med.slotDepth,
    lastMeditationMs: med.lastSit,
    lastSignalMs,
    lastSignalLabel: recencyLabel(lastSignal)
  };
}

function recencyLabel(ageMs) {
  if (!ageMs) return 'no progression signal';
  const s = Math.round(ageMs / 1000);
  if (s < 60) return s + 's ago';
  const m = Math.floor(s / 60);
  if (m < 60) return m + 'm ago';
  const h = Math.floor(m / 60);
  return h + 'h ago';
}

/** Cadre-level timeline rollup: aggregate mastered keys, sits, seniority. */
function cadreRollup(rows) {
  const map = {};
  for (const r of rows) {
    if (!map[r.cadre]) map[r.cadre] = {
      cadre: r.cadre, color: r.color, count: 0,
      mastered: 0, sits: 0, cycle: 0, seniority: 0, converged: 0
    };
    const m = map[r.cadre];
    m.count++;
    m.mastered += r.sovereignMastered;
    m.sits += r.medSits;
    m.cycle += r.cycleCount;
    m.seniority += r.seniority;
    if (r.epochConverged) m.converged++;
  }
  return Object.values(map)
    .map(m => ({
      cadre: m.cadre, color: m.color, count: m.count,
      avgMastered: m.count ? round1(m.mastered / m.count) : 0,
      totalMastered: m.mastered,
      totalSits: m.sits,
      avgCycle: m.count ? Math.round(m.cycle / m.count) : 0,
      avgSeniority: m.count ? round1(m.seniority / m.count) : 0,
      converged: m.converged
    }))
    .sort((a, b) => (b.avgMastered - a.avgMastered) || (b.count - a.count));
}

/**
 * Complete timeline payload from a /api/status snapshot. Pure, deterministic.
 * @returns {object} { generatedAt, generatedMs, epochDay, agents[], cadres[],
 *                     totals, seniorPath, mostAdvanced }
 */
function buildPantheonTimeline(snap, nowMs) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  const agents = asList(snap && snap.agents).filter(a => a && typeof a === 'object');
  const rows = agents.map(a => agentRow(a, now));
  rows.sort((a, b) =>
    (b.sovereignMastered - a.sovereignMastered) ||
    (b.cycleCount - a.cycleCount) ||
    (b.seniority - a.seniority));

  const cadres = cadreRollup(rows);
  const masteredCurve = Array.from({ length: 23 }, (_, i) =>
    rows.filter(r => r.sovereignMastered >= i + 1).length);

  // Seniority path: count of members at or above each of levels 1..5.
  const seniorPath = Array.from({ length: 5 }, (_, i) => ({
    level: i + 1,
    members: rows.filter(r => r.seniority >= i + 1).length
  }));

  const mostAdvanced = rows.length ? rows[0] : null;

  return {
    generatedAt: new Date(now).toISOString(),
    generatedMs: now,
    epochDay: num(snap && snap.state && snap.state.day),
    agents: rows,
    cadres,
    totals: {
      agents: rows.length,
      masteredKeys: rows.reduce((a, r) => a + r.sovereignMastered, 0),
      totalMedSits: rows.reduce((a, r) => a + r.medSits, 0),
      totalReflectionCycles: rows.reduce((a, r) => a + r.cycleCount, 0),
      converged: rows.filter(r => r.epochConverged).length,
      avgSeniority: rows.length ? round1(rows.reduce((a, r) => a + r.seniority, 0) / rows.length) : 0
    },
    masteredCurve,
    seniorPath,
    mostAdvanced
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { buildPantheonTimeline, agentRow, sovereignProgress, meditationContinuity, cadreRollup };
}
