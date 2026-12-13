'use strict';
/**
 * dynasty_conclave_engine.js — pure, tested builder for the DYN Aspen: Conclave
 * analytics widget. Computes a "Dynasty" (lineage) summary and a "Conclave"
 * (requisition consensus) summary from ONE loopback /api/status snapshot.
 * Zero writes, zero egress — all inputs are whatever /api/status already serves.
 */
function asList(x) { return Array.isArray(x) ? x : []; }

/** Nested safe get for the embedded lineage + requisitions blocks. */
function lineageOf(snap) {
  if (!snap || typeof snap !== 'object') return { subagents: [] };
  // /api/status embeds lineage under a top-level `lineage` key.
  const ln = (snap.lineage && typeof snap.lineage === 'object') ? snap.lineage : {};
  return ln;
}
function requisitionsOf(snap) {
  if (!snap || typeof snap !== 'object') return { requisitions: [], pendingCount: 0, totalCount: 0 };
  // /api/status embeds the block under a top-level `requisitions` key.
  const rq = (snap.requisitions && typeof snap.requisitions === 'object') ? snap.requisitions : {};
  return rq;
}

const ICON = {
  Civic: '🏛️', Architects: '📐', Code: '⌨️', Swarm: '🐝', Creative: '🎨', Security: '🛡️'
};

/** Ranked bar entries from a weighted map (label -> number), desc. */
function ranked(counts, limit) {
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit || Infinity);
}

/**
 * dynastySummary(agents) -> {
 *   total, entities, generationMix:[[gen,count]...],
 *   cadreMix:[[cadre,count]...], stateMix, optimizing,
 *   topInitiative:[{name, cadre, initiative, state}...],
 *   avgInitiative, senioritySum, siblingMax, siblingCount
 * }
 */
function dynastySummary(subagents) {
  const agents = asList(subagents).filter(function (a) { return a && typeof a === 'object'; });
  const gen = {}, cadre = {}, state = {};
  let initTotal = 0, seniority = 0, optimizing = 0;
  const initiative = [];
  const parents = {};
  for (const a of agents) {
    const g = a.generation != null ? a.generation : 0;
    gen[g] = (gen[g] || 0) + 1;
    cadre[a.cadre || '—'] = (cadre[a.cadre || '—'] || 0) + 1;
    const st = String(a.state || 'idle');
    state[st] = (state[st] || 0) + 1;
    if (/OPTIMIZ|WORK|BUILD|ACT/.test(st)) optimizing++;
    const ini = Number(a.initiativeScore) || 0;
    initTotal += ini;
    if (Number.isFinite(Number(a.initiativeScore))) {
      initiative.push({
        name: String(a.name || a.id || 'agent'),
        cadre: a.cadre || 'Pantheon',
        initiative: ini,
        state: st
      });
    }
    seniority += Number(a.seniorityLevel) || 0;
    const p = String(a.parentId || (a.parentName || 'ROOT'));
    parents[p] = (parents[p] || 0) + 1;
  }
  initiative.sort((a, b) => b.initiative - a.initiative);
  const siblingCounts = Object.values(parents);
  return {
    total: agents.length,
    entities: agents,
    generationMix: ranked(gen),
    cadreMix: ranked(cadre),
    stateMix: ranked(state),
    optimizing,
    topInitiative: initiative.slice(0, 8),
    avgInitiative: agents.length ? Math.round(initTotal / agents.length) : 0,
    senioritySum: seniority,
    siblingMax: siblingCounts.length ? Math.max(...siblingCounts) : 0,
    siblingCount: siblingCounts.length
  };
}

/**
 * conclaveSummary(requisitions) -> {
 *   total, pendingCount, statusMix, urgencyMix, categoryMix,
 *   avgConsensus, topConsensus:[{agent, cadre, urgency, score, status, category}...],
 *   unanimous, approvedRatio, highUrgencyCount, resolvedCount, resolvedRatio
 * }
 */
function conclaveSummary(rq) {
  const block = rq || {};
  const reqs = asList(block.requisitions || block.items || []).filter(function (r) { return r && typeof r === 'object'; });
  const status = {}, urgency = {}, category = {};
  const byConsensus = [];
  let scoreTotal = 0, approved = 0, highUrgency = 0, unanimous = 0;
  for (const r of reqs) {
    status[r.status || 'UNKNOWN'] = (status[r.status || 'UNKNOWN'] || 0) + 1;
    const u = r.urgency || 'LOW';
    urgency[u] = (urgency[u] || 0) + 1;
    if (/HIGH|CRITICAL/.test(u)) highUrgency++;
    category[r.category || 'other'] = (category[r.category || 'other'] || 0) + 1;
    const sc = Number(r.consensusScore);
    if (Number.isFinite(sc)) {
      scoreTotal += sc;
      if (sc >= 100) unanimous++;
      byConsensus.push({
        agent: String(r.agentName || r.agentId || '—'),
        cadre: r.cadre || 'Pantheon',
        title: String(r.title || r.requestedItem || 'req').slice(0, 60),
        urgency: u,
        score: Math.round(sc),
        status: r.status || 'UNKNOWN',
        category: r.category || 'other'
      });
    }
    if (String(r.status || '').indexOf('APPROVED') >= 0 || String(r.status || '').indexOf('FUNDED') >= 0) approved++;
  }
  byConsensus.sort((a, b) => b.score - a.score);
  const total = reqs.length;
  // Number(resolved) stays finite even under a shape mismatch: enumerate status
  // keys instead of subtracting pendingCount (the "NaN resolved" bug hit in scene6).
  const resolvedFromStatus = Object.entries(status)
    .filter(function (kv) { return kv[0] !== 'PENDING_REVIEW' && kv[0] !== 'UNKNOWN'; })
    .reduce(function (acc, kv) { return acc + Number(kv[1] || 0); }, 0);
  const pend = Number(block.pendingCount);
  const pendValid = Number.isFinite(pend) && pend >= 0 && pend <= total;
  const resolved = pendValid ? total - pend : (total ? Math.max(0, total - resolvedFromStatus) : 0);
  return {
    total,
    pendingCount: pendValid ? pend : total - resolved,
    statusMix: ranked(status),
    urgencyMix: ranked(urgency),
    categoryMix: ranked(category),
    avgConsensus: total ? Math.round(scoreTotal / Math.max(1, byConsensus.length)) : 0,
    topConsensus: byConsensus.slice(0, 6),
    unanimous,
    highUrgencyCount: highUrgency,
    approvedRatio: total ? Math.round((approved / total) * 100) : 0,
    resolvedCount: resolved,
    resolvedRatio: total ? Math.round((resolved / total) * 100) : 0
  };
}

/** Complete widget payload from a /api/status snapshot. Pure, deterministic. */
function buildDynastyConclave(snap) {
  const lineage = lineageOf(snap);
  const dyn = dynastySummary(lineage.subagents);
  const conclave = conclaveSummary(requisitionsOf(snap));
  return {
    dynasty: dyn,
    conclave,
    totalPopulation: Number(lineage.totalPopulation) || dyn.total,
    generationsCount: Number(lineage.generationsCount) || (dyn.generationMix[0] ? dyn.generationMix[0][0] : 0)
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    buildDynastyConclave,
    dynastySummary,
    conclaveSummary,
    lineageOf,
    requisitionsOf,
    ranked,
    ICON
  };
}
