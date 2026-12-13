'use strict';
/**
 * civic_treasury_engine.js — pure, tested builder for the CIVIC TREASURY &
 * VAELOR LEDGER widget: the civilization's economic & on-chain rail, computed
 * from ONE loopback /api/status snapshot. Zero writes, zero egress.
 *
 * Covers four rails the other civic widgets do NOT aggregate:
 *   1. Treasury rail   — goal progress, MRR, SOL/BTC/Stripe holdings, sync health.
 *   2. Monetization    — live apps, price points, verified sales, revenue generated.
 *   3. Vaelor rail     — PoUW chain: block height, supply, proof-of-useful-work minted.
 *   4. Governance rail — imperator term, conclave count, decree, directives, meta-cycle.
 * Plus a composite civic-treasury index (0-100) fusing all four rails.
 */

function num(x) { const n = Number(x); return Number.isFinite(n) ? n : 0; }
function asList(x) { return Array.isArray(x) ? x : []; }
function clip(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
function round1(x) { return Math.round(x * 10) / 10; }
function str(x) { return x == null ? '' : String(x); }

/** Accepts a full /api/status snapshot or a bare state object. */
function stateOf(snap) {
  if (!snap || typeof snap !== 'object') return {};
  return (snap.state && typeof snap.state === 'object') ? snap.state : snap;
}

/** Treasury rail: goal progress + holdings + sync health. */
function treasuryRail(snap) {
  const st = stateOf(snap);
  const goal = num(st.treasuryGoalUSD);
  const current = num(st.currentRevenueUSD);
  const progressPct = goal > 0 ? round1(clip(100 * current / goal, 0, 100)) : 0;
  const syncText = str(st.onChainSyncStatus) + ' ' + str(st.stripeStatus) + ' ' + str(st.phantomWalletStatus);
  const syncHealthy = /verified|live|operational/i.test(syncText);
  return {
    goalUSD: goal,
    currentUSD: current,
    progressPct,
    remainingUSD: goal > 0 ? Math.max(0, round1(goal - current)) : 0,
    mrr: str(st.treasuryMRR),
    sol: str(st.treasurySOL),
    btc: str(st.treasuryBTC),
    stripe: str(st.treasuryStripe),
    solSpotUSD: num(st.solSpotUSD),
    btcSpotUSD: num(st.btcSpotUSD),
    lastOnChainSync: str(st.lastOnChainSync),
    syncStatus: str(st.onChainSyncStatus),
    realOnChainTxs: asList(st.realOnChainTxs).length,
    stripeStatus: str(st.stripeStatus),
    phantomWalletStatus: str(st.phantomWalletStatus),
    syncHealthy
  };
}

/** Monetization rail: live apps, price points, revenue, verified sales. */
function monetizationRail(snap) {
  const st = stateOf(snap);
  const apps = asList(st.activeMonetizedApps).filter(a => a && typeof a === 'object');
  const live = apps.filter(a => /live|deployed/i.test(str(a.status)));
  const prices = [...new Set(apps.map(a => num(a.priceUSD)).filter(p => p > 0))].sort((a, b) => a - b);
  return {
    appCount: apps.length,
    liveCount: live.length,
    pricePoints: prices,
    avgPriceUSD: prices.length ? round1(prices.reduce((s, p) => s + p, 0) / prices.length) : 0,
    revenueGeneratedUSD: round1(apps.reduce((s, a) => s + num(a.revenueGeneratedUSD), 0)),
    verifiedSalesCount: apps.reduce((s, a) => s + num(a.verifiedSalesCount), 0)
  };
}

/** Vaelor rail: PoUW chain block height, supply, minted. */
function vaelorRail(snap) {
  const st = stateOf(snap);
  const supply = num(st.vaelorSupplyVlr);
  const minted = num(st.vaelorPouwMintedVlr);
  return {
    blockHeight: num(st.vaelorBlockHeight),
    supplyVlr: supply,
    pouwMintedVlr: minted,
    pouwRatio: supply > 0 ? round1(clip(100 * minted / supply, 0, 100)) : 0
  };
}

/** Governance rail: imperator term, conclave, decree, directives, meta-cycle. */
function governanceRail(snap) {
  const st = stateOf(snap);
  const total = num(st.leaderTermTotalSec);
  const remaining = num(st.leaderTermRemainingSec);
  const termProgressPct = total > 0 ? round1(clip(100 * (1 - remaining / total), 0, 100)) : 0;
  const dec = (st.currentDecree && typeof st.currentDecree === 'object') ? st.currentDecree : null;
  return {
    leader: str(st.currentLeader),
    leaderTitle: str(st.leaderTitle),
    termMode: str(st.leaderTermMode),
    termTotalSec: total,
    termRemainingSec: remaining,
    termProgressPct,
    conclaveCount: num(st.conclaveCount),
    metaEvolutionCycle: num(st.metaEvolutionCycle),
    directives: asList(st.activeDirectives).length,
    decree: dec ? {
      leaderName: str(dec.leaderName),
      title: str(dec.title),
      mandate: str(dec.mandate),
      timestamp: str(dec.timestamp)
    } : null
  };
}

/**
 * Composite civic-treasury index (0-100): treasury progress (0-30), sync health
 * (0-20), monetization breadth (0-20), Vaelor PoUW activity (0-15), governance
 * continuity (0-15). All five rails fused; deterministic.
 */
function treasuryIndex(tr, mo, va, go) {
  const tB = Math.min(30, Math.round(tr.progressPct * 0.3));
  const sB = tr.syncHealthy ? 20 : 0;
  const mB = Math.min(20, Math.round(mo.liveCount * 3));
  const vB = Math.min(15, Math.round(va.pouwRatio * 0.15));
  const gB = Math.min(15, Math.round(go.termProgressPct * 0.15));
  return Math.max(0, Math.min(100, tB + sB + mB + vB + gB));
}

function bandOf(idx) {
  return idx >= 70 ? 'SOVEREIGN' : idx >= 45 ? 'ACCUMULATING' : idx >= 25 ? 'SEEDING' : 'DORMANT';
}

/** Complete widget payload from a /api/status snapshot. Pure, deterministic. */
function buildCivicTreasury(snap) {
  const treasury = treasuryRail(snap);
  const monetization = monetizationRail(snap);
  const vaelor = vaelorRail(snap);
  const governance = governanceRail(snap);
  const index = treasuryIndex(treasury, monetization, vaelor, governance);
  return { treasury, monetization, vaelor, governance, index, band: bandOf(index) };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    buildCivicTreasury, treasuryRail, monetizationRail, vaelorRail,
    governanceRail, treasuryIndex, bandOf, stateOf
  };
}
