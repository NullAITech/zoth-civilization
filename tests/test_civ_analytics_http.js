'use strict';
// HTTP integration test for the read-only GET /api/civ-analytics route.
// Requires the real server module and starts it on an ephemeral port (0) so it
// never collides with the live :9393 instance. Asserts the route is reachable,
// returns well-formed civic analytics JSON, is served no-store, and performs
// NO writes to the engine snapshot (read-only contract).
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { server: civServer, engine, startServer } = require('../server.js');

const RAIL_KEYS = ['teamCount', 'postCount', 'pullCount', 'placeMix', 'ownerMix', 'activeOwners'];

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

test('GET /api/civ-analytics returns 200, no-store, well-formed envelope', async () => {
  const res = await getJson('/api/civ-analytics');
  assert.equal(res.status, 200, `expected 200, got ${res.status}`);
  assert.match(res.headers['content-type'], /application\/json/);
  assert.equal(res.headers['cache-control'], 'no-store');
  const b = res.body;
  assert.equal(typeof b, 'object');
  for (const k of ['index', 'band', 'economy', 'census', 'sprawl']) {
    assert.ok(k in b, `missing envelope field: ${k}`);
  }
  assert.equal(typeof b.index, 'number');
  assert.equal(typeof b.band, 'string');
});

test('GET /api/civ-analytics exposes the four-rail civic distribution card with full schema', async () => {
  const { body } = await getJson('/api/civ-analytics');
  assert.equal(typeof body.rail, 'object', 'rail must be an object payload');
  assert.ok(!Array.isArray(body.rail), 'rail is a single distribution object, not an array');
  for (const k of RAIL_KEYS) assert.ok(k in body.rail, `rail missing key: ${k}`);
  // The four rail cards are the sub-metrics: outreach team, posts, pull signals, active owners.
  assert.equal(typeof body.rail.teamCount, 'number');
  assert.equal(typeof body.rail.postCount, 'number');
  assert.equal(typeof body.rail.pullCount, 'number');
  assert.equal(typeof body.rail.activeOwners, 'number');
  assert.ok(Array.isArray(body.rail.placeMix), 'placeMix must be array');
  assert.ok(Array.isArray(body.rail.ownerMix), 'ownerMix must be array');
  assert.equal(typeof body.economy.total, 'number');
  assert.equal(typeof body.census.total, 'number');
  assert.equal(typeof body.sprawl.total, 'number');
});

test('GET /api/civ-analytics is read-only: engine snapshot is unchanged after the call', async () => {
  const realTick = engine.tick;
  engine.tick = () => {};
  try {
    const beforeSnap = engine.getSnapshot();
    await getJson('/api/civ-analytics');
    await getJson('/api/civ-analytics');
    const afterSnap = engine.getSnapshot();
    assert.deepStrictEqual(JSON.parse(JSON.stringify(afterSnap)), JSON.parse(JSON.stringify(beforeSnap)),
      'snapshot mutated — the route must be read-only');
  } finally {
    engine.tick = realTick;
  }
});

test('wrong method on /api/civ-analytics is rejected, never 200-by-write', async () => {
  const res = await new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port: civServer.address().port, path: '/api/civ-analytics', method: 'POST', timeout: 8000 }, (r) => {
      r.resume();
      r.on('end', () => resolve({ status: r.statusCode }));
    });
    req.on('error', reject);
    req.end();
  });
  assert.notEqual(res.status, 200, 'POST to a read-only analytics route must not return 200');
});
