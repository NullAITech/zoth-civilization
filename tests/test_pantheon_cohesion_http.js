'use strict';
// HTTP integration test for the read-only GET /api/pantheon-cohesion route.
// Starts the real server module on an ephemeral port (0) so it never collides
// with the live :9393 instance. Asserts the route is reachable, returns a
// well-formed cadre-cohesion payload, is served no-store, and performs NO
// writes to the engine snapshot (read-only contract).
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { server: civServer, engine, startServer } = require('../server.js');

function getJson(path) {
  return new Promise((resolve, reject) => {
    const req = http.get({ hostname: '127.0.0.1', port: civServer.address().port, path, timeout: 8000 }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
        } catch (e) {
          reject(new Error(`bad json: ${e.message}`));
        }
      });
    });
    req.on('error', reject);
  });
}

before(async () => {
  await startServer(0);
  await new Promise((r) => setTimeout(r, 100));
});

after(() => {
  civServer.close();
});

test('GET /api/pantheon-cohesion returns 200, no-store, well-formed envelope', async () => {
  const res = await getJson('/api/pantheon-cohesion');
  assert.equal(res.status, 200, `expected 200, got ${res.status}`);
  assert.match(res.headers['content-type'], /application\/json/);
  assert.equal(res.headers['cache-control'], 'no-store');
  const b = res.body;
  assert.equal(typeof b, 'object');
  for (const k of ['generatedAt', 'generatedMs', 'cohesion', 'band', 'breadth', 'balance', 'morale', 'engagement', 'cadres', 'totals']) {
    assert.ok(k in b, `missing envelope field: ${k}`);
  }
  assert.equal(typeof b.cohesion, 'number');
  assert.ok(b.cohesion >= 0 && b.cohesion <= 100, `cohesion out of range: ${b.cohesion}`);
  assert.ok(Array.isArray(b.cadres));
  assert.equal(typeof b.totals, 'object');
  assert.equal(typeof b.totals.agents, 'number');
});

test('cadre rollups carry the full schema', async () => {
  const { body } = await getJson('/api/pantheon-cohesion');
  const a = body.cadres[0];
  assert.ok(a, 'expected at least one cadre from the live snapshot');
  for (const k of ['cadre', 'count', 'engaged', 'workRatio', 'avgInitiative', 'avgPrana', 'avgSeniority', 'topContributor']) {
    assert.ok(k in a, `cadre rollup missing key: ${k}`);
  }
  assert.equal(typeof a.count, 'number');
  assert.equal(typeof a.workRatio, 'number');
  assert.ok(a.workRatio >= 0 && a.workRatio <= 100);
  // total agent count across cadres never exceeds snapshot
  const snapTotal = (engine.getSnapshot().agents || []).length;
  const sum = body.cadres.reduce((acc, c) => acc + c.count, 0);
  assert.equal(sum, body.totals.agents);
  assert.ok(sum <= snapTotal || snapTotal === 0);
});

test('GET /api/pantheon-cohesion is read-only: engine snapshot unchanged', async () => {
  const realTick = engine.tick;
  engine.tick = () => {};
  try {
    const beforeSnap = engine.getSnapshot();
    await getJson('/api/pantheon-cohesion');
    await getJson('/api/pantheon-cohesion');
    const afterSnap = engine.getSnapshot();
    assert.deepStrictEqual(JSON.parse(JSON.stringify(afterSnap)), JSON.parse(JSON.stringify(beforeSnap)),
      'snapshot mutated — the route must be read-only');
  } finally {
    engine.tick = realTick;
  }
});

test('POST to /api/pantheon-cohesion is rejected, never 200-by-write', async () => {
  const res = await new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port: civServer.address().port, path: '/api/pantheon-cohesion', method: 'POST', timeout: 8000 }, (r) => {
      r.resume();
      r.on('end', () => resolve({ status: r.statusCode }));
    });
    req.on('error', reject);
    req.end();
  });
  assert.notEqual(res.status, 200, 'POST to a read-only cohesion route must not return 200');
});
