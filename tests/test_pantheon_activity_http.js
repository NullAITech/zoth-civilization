'use strict';
// HTTP integration test for the read-only GET /api/pantheon-activity route.
// Starts the real server module on an ephemeral port (0) so it never collides
// with the live :9393 instance. Asserts the route is reachable, returns a
// well-formed execute-activity board, is served no-store, and performs NO
// writes to the engine snapshot (read-only contract).
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { server: civServer, engine, startServer } = require('../server.js');

const ROW_KEYS = ['id', 'name', 'cadre', 'color', 'stateClass', 'state', 'action',
  'targetApp', 'appId', 'mode', 'tool', 'seniority', 'initiative', 'prana',
  'lastAdytum', 'lastActiveMs', 'lastActiveLabel', 'lastMsg'];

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

test('GET /api/pantheon-activity returns 200, no-store, well-formed envelope', async () => {
  const res = await getJson('/api/pantheon-activity');
  assert.equal(res.status, 200, `expected 200, got ${res.status}`);
  assert.match(res.headers['content-type'], /application\/json/);
  assert.equal(res.headers['cache-control'], 'no-store');
  const b = res.body;
  assert.equal(typeof b, 'object');
  for (const k of ['generatedAt', 'generatedMs', 'totals', 'topTools', 'agents']) {
    assert.ok(k in b, `missing envelope field: ${k}`);
  }
  assert.equal(typeof b.totals, 'object');
  assert.ok(Array.isArray(b.agents));
  assert.ok(Array.isArray(b.topTools));
});

test('agent rows carry the full execution schema', async () => {
  const { body } = await getJson('/api/pantheon-activity');
  const a = body.agents[0];
  assert.ok(a, 'expected at least one agent row from the live snapshot');
  for (const k of ROW_KEYS) assert.ok(k in a, `agent row missing key: ${k}`);
  assert.equal(typeof a.stateClass, 'string');
  assert.ok(['working', 'focused', 'med', 'idle'].includes(a.stateClass),
    `unexpected stateClass: ${a.stateClass}`);
  assert.equal(typeof a.initiative, 'number');
  assert.equal(typeof a.lastActiveMs, 'number');
});

test('GET /api/pantheon-activity is read-only: engine snapshot unchanged', async () => {
  const realTick = engine.tick;
  engine.tick = () => {};
  try {
    const beforeSnap = engine.getSnapshot();
    await getJson('/api/pantheon-activity');
    await getJson('/api/pantheon-activity');
    const afterSnap = engine.getSnapshot();
    assert.deepStrictEqual(JSON.parse(JSON.stringify(afterSnap)), JSON.parse(JSON.stringify(beforeSnap)),
      'snapshot mutated — the route must be read-only');
  } finally {
    engine.tick = realTick;
  }
});

test('POST to /api/pantheon-activity is rejected, never 200-by-write', async () => {
  const res = await new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port: civServer.address().port, path: '/api/pantheon-activity', method: 'POST', timeout: 8000 }, (r) => {
      r.resume();
      r.on('end', () => resolve({ status: r.statusCode }));
    });
    req.on('error', reject);
    req.end();
  });
  assert.notEqual(res.status, 200, 'POST to a read-only activity route must not return 200');
});
