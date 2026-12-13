'use strict';
/**
 * civic_analytics_engine.js — pure, tested builder for the CIVIC ANALYTICS
 * widget: "material economy" of the civilization, computed from ONE loopback
 * /api/status snapshot. Zero writes, zero egress.
 *
 * Covers four rails the other civic widgets do NOT aggregate:
 *   1. Building economy   — construction level/category histogram, build stats.
 *   2. Civic distribution  — outreach rail: team, posts, places, active owners.
 *   3. Colony census       — colonial footprint: population, leveled colonies.
 *   4. Account sprawl      — linked-service exposure, secured (password) ratio.
 * Plus a composite civic-production index (0-100) fusing all four rails.
 */
function asList(x) { return Array.isArray(x) ? x : []; }
function num(x) { const n = Number(x); return Number.isFinite(n) ? n : 0; }

function buildingsOf(snap) {
  if (!snap || typeof snap !== 'object') return [];
  const b = snap.buildings;
  if (Array.isArray(b)) return b.filter(x => x && typeof x === 'object');
  if (b && typeof b === 'object' && Array.isArray(b.items)) return b.items;
  return [];
}
function distributionOf(snap) {
  if (!snap || typeof snap !== 'object') return { team: [], posts: [] };
  const d = snap.distribution || {};
  return {
    team: asList(d.team).filter(x => x && typeof x === 'object'),
    posts: asList(d.posts).filter(x => x && typeof x === 'object')
  };
}
function coloniesOf(snap) {
  if (!snap || typeof snap !== 'object') return [];
  const lin = snap.lineage || {};
  const col = asList(lin.colonies).filter(x => x && typeof x === 'object');
  if (col.length) return col;
  // fallback: first-level objects whose id starts with colony_
  if (lin && typeof lin === 'object') {
    return Object.values(lin).filter(v => v && typeof v === 'object'
      && typeof v.id === 'string' && v.id.indexOf('colony_') === 0);
  }
  return [];
}
function accountsOf(snap) {
  if (!snap || typeof snap !== 'object') return [];
  return asList(snap.accounts).filter(x => x && typeof x === 'object');
}

/** rank a {label:number} map descending, optional limit. */
function ranked(counts, limit) {
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, limit || Infinity);
}

/**
 * buildingEconomy(buildings) -> {
 *   total, levelsSum, avgLevel, maxLevel,
 *   levelHist:[[lv,count]...], categoryMix, typeMix,
 *   legendaryCount (buildings at max level),
 *   stats: { adytumCycles, initiationsLogged, dailyOutput }
 * }
 */
function buildingEconomy(buildings) {
  const b = asList(buildings).filter(x => x && typeof x === 'object');
  const lvl = {}, cat = {}, typ = {};
  let lvSum = 0, maxLv = 0, legendary = 0;
  let adytum = 0, initLog = 0, dailyOut = 0;
  for (const x of b) {
    const l = num(x.level);
    lvSum += l; if (l > maxLv) maxLv = l;
    lvl[l] = (lvl[l] || 0) + 1;
    cat[x.category || 'unclassified'] = (cat[x.category || 'unclassified'] || 0) + 1;
    typ[x.type || 'structure'] = (typ[x.type || 'structure'] || 0) + 1;
    const st = x.stats || {};
    adytum += num(st.adytumCycles);
    initLog += num(st.initiationsLogged);
    dailyOut += num(st.dailyOutput);
  }
  const atMax = b.filter(x => num(x.level) === maxLv && maxLv > 0);
  legendary = atMax.length;
  return {
    total: b.length,
    levelsSum: lvSum,
    avgLevel: b.length ? Math.round((lvSum / b.length) * 10) / 10 : 0,
    maxLevel: maxLv,
    legendaryCount: legendary,
    levelHist: ranked(lvl, 12),
    categoryMix: ranked(cat, 8),
    typeMix: ranked(typ, 10),
    stats: { adytumCycles: adytum, initiationsLogged: initLog, dailyOutput: dailyOut }
  };
}

/**
 * distributionRail(distribution) -> {
 *   teamCount, pullCount (posts that mention pull/start/up),
 *   placeMix, ownerMix, activeOwners (owners posting), postCount
 * }
 */
function distributionRail(dist) {
  const d = dist || {};
  const team = asList(d.team).filter(x => x && typeof x === 'object');
  const posts = asList(d.posts).filter(x => x && typeof x === 'object');
  const place = {}, owner = {};
  let pull = 0;
  for (const p of posts) {
    const pl = p.place || 'web';
    place[pl] = (place[pl] || 0) + 1;
    const o = p.ownerId || p.ownerName || p.id || '—';
    owner[o] = (owner[o] || 0) + 1;
    if (/SHOW|LAUNCH|START|UP|INTRO|POST/i.test(String(p.title || p.action || p.body || ''))) pull++;
  }
  return {
    teamCount: team.length,
    postCount: posts.length,
    pullCount: pull,
    placeMix: ranked(place, 10),
    ownerMix: ranked(owner, 8),
    activeOwners: Object.keys(owner).length
  };
}

/**
 * colonyCensus(colonies) -> {
 *   total, totalPopulation, avgPop, maxLevel,
 *   levelHist, focusMix, namedCols:[[name,pop]...]
 * }
 */
function colonyCensus(colonies) {
  const cols = asList(colonies).filter(x => x && typeof x === 'object');
  const lvl = {}, focus = {}, named = [];
  let pop = 0, maxLv = 0;
  for (const c of cols) {
    const p = num(c.population); pop += p;
    const l = num(c.level); if (l > maxLv) maxLv = l;
    lvl[l] = (lvl[l] || 0) + 1;
    focus[c.focus ? String(c.focus).split(',')[0].trim() : 'frontier'] = (focus[c.focus ? String(c.focus).split(',')[0].trim() : 'frontier'] || 0) + 1;
    named.push([String(c.name || c.id || 'colony'), p]);
  }
  named.sort((a, b) => b[1] - a[1]);
  return {
    total: cols.length,
    totalPopulation: pop,
    avgPop: cols.length ? Math.round((pop / cols.length) * 10) / 10 : 0,
    maxLevel: maxLv,
    levelHist: ranked(lvl, 8),
    focusMix: ranked(focus, 6),
    namedCols: named.slice(0, 6)
  };
}

/**
 * accountSprawl(accounts) -> {
 *   total, securedCount, securedRatio,
 *   serviceMix, topService (single-str label)
 * }
 */
function accountSprawl(accounts) {
  const accs = asList(accounts).filter(x => x && typeof x === 'object');
  const svc = {};
  let secured = 0;
  for (const a of accs) {
    if (a.hasPassword === true || a.hasPassword === 'true' || String(a.hasPassword || '').toLowerCase() === 'yes') secured++;
    const s = String(a.service || a.platform || 'other').trim() || 'other';
    svc[s] = (svc[s] || 0) + 1;
  }
  const top = ranked(svc, 8);
  return {
    total: accs.length,
    securedCount: secured,
    securedRatio: accs.length ? Math.round((secured / accs.length) * 100) : 0,
    serviceMix: top,
    topService: top[0] ? top[0][0] : '—'
  };
}

/** Composite civic-production index (0-100): economy 35, rail 20, census 20, sprawl 25. */
function civicIndex(economy, rail, census, sprawl) {
  const eB = economy.total ? Math.min(100, Math.round((20 * economy.levelsSum) / Math.max(1, economy.total) + economy.maxLevel * 4)) : 0;
  const rB = rail.postCount ? Math.min(100, Math.round(rail.activeOwners * 8 + rail.pullCount * 4)) : 0;
  // sprawl: fewer distinct services is tighter; 100 at 1 service down to 0 at 40+.
  const sN = Math.max(0, Math.min(1, 1 - (sprawl.serviceMix.length - 1) / 40));
  const sB = Math.round(90 * sN + 10 * sprawl.securedRatio / 100);
  const cB = census.total ? Math.min(100, Math.round(40 * census.totalPopulation / Math.max(1, census.maxLevel * 20) + census.total * 3)) : 0;
  return Math.max(0, Math.min(100, Math.round(0.35 * eB + 0.20 * rB + 0.20 * cB + 0.25 * sB)));
}

function bandOf(idx) {
  return idx >= 70 ? 'EXPANDING' : idx >= 45 ? 'SUSTAINED' : idx >= 25 ? 'CONTRACTING' : 'INHIBITED';
}

/** Complete widget payload from a /api/status snapshot. Pure, deterministic. */
function buildCivicAnalytics(snap) {
  const economy = buildingEconomy(buildingsOf(snap));
  const rail = distributionRail(distributionOf(snap));
  const census = colonyCensus(coloniesOf(snap));
  const sprawl = accountSprawl(accountsOf(snap));
  const index = civicIndex(economy, rail, census, sprawl);
  return {
    economy,
    rail,
    census,
    sprawl,
    index,
    band: bandOf(index)
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    buildCivicAnalytics, buildingEconomy, distributionRail, colonyCensus,
    accountSprawl, civicIndex, bandOf, buildingsOf, distributionOf, coloniesOf, accountsOf, ranked
  };
}
