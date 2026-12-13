'use strict';
// HTTP integration test for the remaining read-only civic & Pantheon analytics
// routes: Civic Treasury & Vaelor Ledger (/api/civic-treasury), Research Desk
// (/api/research, /api/pantheon-research), Hermetic Rite (/api/hermetic-rite),
// Vitality/Timeline/Keycycle (/api/pantheon-vitality, /api/pantheon-timeline,
// /api/pantheon-keycycle), Requisition Ledger (/api/requisitions, /api/wishlist),
// and system health (/api/system/health).
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { server: civServer, engine, startServer } = require('../server.js');

function requestJson(path, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port: civServer.address().port,
      path,
      method,
      timeout: 8000
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let body = null;
        try { body = JSON.parse(raw); } catch (_) { body = raw; }
        resolve({ status: res.statusCode, headers: res.headers, body });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

before(async () => {
  await startServer(0);
  await new Promise((r) => setTimeout(r, 100));
});

after(() => {
  civServer.close();
});

test('GET /api/civic-treasury returns Civic Treasury & Vaelor Ledger schema', async () => {
  const res = await requestJson('/api/civic-treasury');
  assert.equal(res.status, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
  const b = res.body;
  for (const k of ['treasury', 'monetization', 'vaelor', 'governance', 'index', 'band']) {
    assert.ok(k in b, `missing civic-treasury key: ${k}`);
  }
  assert.equal(typeof b.index, 'number');
  assert.ok(b.index >= 0 && b.index <= 100);
  assert.equal(typeof b.vaelor.blockHeight, 'number');
  assert.equal(typeof b.vaelor.supplyVlr, 'number');
  assert.equal(typeof b.treasury.goalUSD, 'number');
});

test('GET /api/research and /api/pantheon-research return Research Desk analytics', async () => {
  const raw = await requestJson('/api/research');
  assert.equal(raw.status, 200);
  assert.equal(raw.headers['cache-control'], 'no-store');
  assert.ok(Array.isArray(raw.body.facts));

  const res = await requestJson('/api/pantheon-research');
  assert.equal(res.status, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
  for (const k of ['meta', 'sources', 'tags', 'readers', 'velocity', 'latest', 'knowledgeIndex']) {
    assert.ok(k in res.body, `missing pantheon-research key: ${k}`);
  }
  assert.equal(typeof res.body.knowledgeIndex, 'number');
  assert.ok(res.body.knowledgeIndex >= 0 && res.body.knowledgeIndex <= 100);
});

test('GET /api/hermetic-rite returns Hermetic Rite analytics envelope', async () => {
  const res = await requestJson('/api/hermetic-rite');
  assert.equal(res.status, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
  for (const k of ['totals', 'keys', 'principles', 'cadres', 'feed', 'index', 'band']) {
    assert.ok(k in res.body, `missing hermetic-rite key: ${k}`);
  }
  assert.equal(typeof res.body.index, 'number');
});

test('GET /api/pantheon-vitality, /api/pantheon-timeline, /api/pantheon-keycycle return valid envelopes', async () => {
  const vit = await requestJson('/api/pantheon-vitality');
  assert.equal(vit.status, 200);
  assert.equal(vit.headers['cache-control'], 'no-store');
  assert.ok(Array.isArray(vit.body.agents));
  assert.ok(vit.body.agents.length >= 21);

  const tl = await requestJson('/api/pantheon-timeline');
  assert.equal(tl.status, 200);
  assert.equal(tl.headers['cache-control'], 'no-store');
  assert.ok(Array.isArray(tl.body.agents));
  assert.ok(Array.isArray(tl.body.cadres));

  const kc = await requestJson('/api/pantheon-keycycle');
  assert.equal(kc.status, 200);
  assert.equal(kc.headers['cache-control'], 'no-store');
  assert.ok(Array.isArray(kc.body.members));
  assert.ok(Array.isArray(kc.body.keyCoverage));
  assert.equal(kc.body.keyCoverage.length, 22);
});

test('GET /api/requisitions and /api/wishlist return Requisition Ledger snapshot', async () => {
  const reqRes = await requestJson('/api/requisitions');
  assert.equal(reqRes.status, 200);
  assert.ok(Array.isArray(reqRes.body.requisitions));

  const wishRes = await requestJson('/api/wishlist');
  assert.equal(wishRes.status, 200);
  assert.ok(Array.isArray(wishRes.body.requisitions));
});

test('GET /api/system/health returns ok telemetry and read-only routes reject POST', async () => {
  const health = await requestJson('/api/system/health');
  assert.equal(health.status, 200);
  assert.equal(typeof health.body, 'object');

  const realTick = engine.tick;
  engine.tick = () => {};
  try {
    const beforeSnap = JSON.parse(JSON.stringify(engine.getSnapshot()));
    for (const route of ['/api/civic-treasury', '/api/pantheon-research', '/api/hermetic-rite', '/api/pantheon-vitality', '/api/pantheon-timeline', '/api/pantheon-keycycle']) {
      await requestJson(route, 'GET');
      const postRes = await requestJson(route, 'POST');
      assert.notEqual(postRes.status, 200, `POST ${route} must not return 200`);
    }
    const afterSnap = JSON.parse(JSON.stringify(engine.getSnapshot()));
    assert.deepStrictEqual(afterSnap, beforeSnap, 'read-only routes must not mutate engine snapshot');
  } finally {
    engine.tick = realTick;
  }
});
