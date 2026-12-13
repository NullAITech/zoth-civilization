'use strict';
/**
 * pantheon_activity_engine.js — pure, tested builder for the PANTHEON
 * EXECUTION-ACTIVITY board (read-only). Computed from ONE /api/status
 * snapshot. Zero writes, zero egress.
 *
 * The scene6 per-agent timeline previously only echoed recentMessages
 * (chat traffic) — quiet-but-busy agents rendered as "quiet this window".
 * This engine instead surfaces EVERY agent's live running telemetry from
 * the snapshot: conscious action/target/mode, active tool, state class,
 * initiative, prana, seniority, and a computed last-activity recency from
 * the union of (recent chat, last adytum meditation, recent speech window).
 */

/** Numeric and array guards. */
function num(x) { const n = Number(x); return Number.isFinite(n) ? n : 0; }
function asList(x) { return Array.isArray(x) ? x : []; }
function clip(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }

/**
 * Classify a raw state string into a small working category:
 *   working  — actively building/crafting
 *   focused  — deep immersion
 *   med      — meditating / adytum / retreat
 *   idle     — resting / idle / dormant
 */
function stateClass(st) {
  const t = String(st || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (!t) return 'idle';
  if (/BUILD|CRAFT|ENGINEER|FORGE|WRITE|COMPOSE/.test(t)) return 'working';
  if (/FOCUS|IMMERSE|DEEP|SINGLE|STUDY/.test(t)) return 'focused';
  if (/MEDIT|SITTING|PRAYER|CONTEMPLAT|RETREAT|SABBA|SLEEP/.test(t)) return 'med';
  if (/WANDER|IDLE|REST|DORMANT|STANDBY/.test(t)) return 'idle';
  return 'idle';
}

/**
 * Compute "last active" epoch-ms for one agent from the snapshot:
 * the newest of recent chat by this sender, last adytum meditation,
 * and the start of the current speech window. Static 24h+ task seeds
 * (from the constructor prompt) are deliberately ignored so a seeded
 * agent that never speaks/touches work reads as idle, not "active".
 */
function lastActiveMs(agent, chatBySender, nowMs) {
  let best = 0;
  const ch = chatBySender[String(agent.id || agent.name || '').toLowerCase()];
  if (Array.isArray(ch)) {
    for (const m of ch) {
      const ts = Date.parse(m.timestamp || '');
      if (ts && ts > best) best = ts;
    }
  }
  const med = num(agent.lastAdytumMeditation);
  if (med > best) best = med;
  // speech window: speechExpires - ~30s lifetime, only if in the future-ish past.
  const expire = num(agent.speechExpires);
  if (expire > nowMs + 5000 * 60 && expire > best) {
    // absurd far-future lifetime would inflate recency; only count it
    // when it sits within a sane 10-minute window.
    best = Math.max(best, nowMs - 30000);
  } else if (expire && expire > best) {
    best = Math.max(best, nowMs - 30000);
  }
  return Math.max(0, best); // ms; 0 = no activity signal
}

function recencyLabel(ageMs) {
  if (!ageMs) return 'no recent signal';
  const s = Math.round(ageMs / 1000);
  if (s < 5) return 'now';
  if (s < 60) return s + 's ago';
  const m = Math.floor(s / 60);
  if (m < 60) return m + 'm ago';
  const h = Math.floor(m / 60);
  return h + 'h ago';
}

/** Build one row for an agent. Data only — no HTML. */
function agentRow(agent, chatBySender, nowMs) {
  const last = lastActiveMs(agent, chatBySender, nowMs);
  const task = (agent.consciousTask && typeof agent.consciousTask === 'object') ? agent.consciousTask : {};
  const rawState = agent.state || (task.action ? task.action : '');
  const cls = stateClass(rawState);
  const senderMsgs = chatBySender[String(agent.id || agent.name || '').toLowerCase()] || [];
  return {
    id: String(agent.id || agent.name || '?'),
    name: String(agent.name || agent.id || '?'),
    cadre: String(agent.cadre || '—'),
    color: agent.color || '#8A8F98',
    stateClass: cls,
    state: String(agent.state || ''),
    action: String(task.action || '').slice(0, 140),
    targetApp: String(task.targetApp || ''),
    appId: String(task.appId || ''),
    mode: String(task.mode || ''),
    tool: String(agent.toolActive || ''),
    seniority: num(agent.seniorityLevel),
    initiative: clip(Math.round(num(agent.initiativeScore)), 0, 100),
    prana: clip(Math.round(num(agent.prana)), 0, 100),
    lastAdytum: num(agent.lastAdytumMeditation),
    lastActiveMs: last,
    lastActiveLabel: recencyLabel(last ? (nowMs - last) : 0),
    lastMsg: senderMsgs.length ? String(senderMsgs[senderMsgs.length - 1].text || '').slice(0, 160) : ''
  };
}

/**
 * Complete board payload from a snapshot.
 * @returns {object} { generatedAt, generatedMs, agents[], totals, topTool }
 */
function buildPantheonActivity(snap, nowMs) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  const agents = asList(snap && snap.agents).filter(a => a && typeof a === 'object');
  const chatBySender = {};
  for (const m of asList(snap && snap.recentMessages)) {
    if (!m || typeof m !== 'object') continue;
    const k = String(m.sender || 'sys').toLowerCase();
    if (!chatBySender[k]) chatBySender[k] = [];
    chatBySender[k].push(m);
  }
  const rows = agents.map(a => agentRow(a, chatBySender, now));
  rows.sort((a, b) => b.lastActiveMs - a.lastActiveMs);

  const counts = { working: 0, focused: 0, med: 0, idle: 0 };
  let initSum = 0, pranaSum = 0;
  const toolCount = {};
  for (const r of rows) {
    counts[r.stateClass] = (counts[r.stateClass] || 0) + 1;
    initSum += r.initiative; pranaSum += r.prana;
    if (r.tool) toolCount[r.tool] = (toolCount[r.tool] || 0) + 1;
  }
  const topTool = Object.entries(toolCount).sort((a, b) => b[1] - a[1]).slice(0, 3)
    .map(([t, c]) => ({ tool: t, count: c }));
  return {
    generatedAt: new Date(now).toISOString(),
    generatedMs: now,
    totals: {
      count: rows.length,
      working: counts.working || 0,
      focused: counts.focused || 0,
      med: counts.med || 0,
      idle: counts.idle || 0,
      avgInitiative: rows.length ? Math.round(initSum / rows.length) : 0,
      avgPrana: rows.length ? Math.round(pranaSum / rows.length) : 0
    },
    topTools: topTool,
    agents: rows
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { buildPantheonActivity, agentRow, lastActiveMs, stateClass, recencyLabel };
}
