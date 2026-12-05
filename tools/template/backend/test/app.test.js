'use strict';
const test = require('node:test');
const assert = require('node:assert');
const jwt = require('jsonwebtoken');
const { createApp } = require('../src/app');

const config = { name: 'test', statuses: ['a', 'b'] };
const SECRET = 'unit-test-secret';

// Fake db: users table returns the requested user, everything else is empty.
function fakeDb(user) {
  return {
    async query(sql) {
      if (sql.includes('FROM users WHERE id')) return user ? [user] : [];
      if (sql.startsWith('SELECT 1')) return [];
      return [];
    },
  };
}

async function request(app, method, path, { token, body } = {}) {
  const server = app.listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, json: await res.json() };
  } finally {
    server.close();
  }
}

test('GET /health responds ok', async () => {
  const app = createApp({ db: fakeDb(null), config, jwtSecret: SECRET });
  const res = await request(app, 'GET', '/health');
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.json.status, 'ok');
});

test('protected routes reject missing token', async () => {
  const app = createApp({ db: fakeDb(null), config, jwtSecret: SECRET });
  const res = await request(app, 'GET', '/records');
  assert.strictEqual(res.status, 401);
});

test('normal user cannot write the catalog (403)', async () => {
  const user = { id: 2, name: 'U', role: 'user', active: 1 };
  const app = createApp({ db: fakeDb(user), config, jwtSecret: SECRET });
  const token = jwt.sign({ id: 2, role: 'user' }, SECRET);
  const res = await request(app, 'POST', '/catalog', { token, body: { name: 'Nueva' } });
  assert.strictEqual(res.status, 403);
});

test('register validates input (422)', async () => {
  const app = createApp({ db: fakeDb(null), config, jwtSecret: SECRET });
  const res = await request(app, 'POST', '/auth/register', { body: { name: 'A', email: 'bad', password: '123' } });
  assert.strictEqual(res.status, 422);
  assert.ok(res.json.details.length >= 3);
});

test('superadmin passes role check and validation runs (422 on bad body)', async () => {
  const admin = { id: 1, name: 'A', role: 'superadmin', active: 1 };
  const app = createApp({ db: fakeDb(admin), config, jwtSecret: SECRET });
  const token = jwt.sign({ id: 1, role: 'superadmin' }, SECRET);
  const res = await request(app, 'POST', '/catalog', { token, body: { name: '' } });
  assert.strictEqual(res.status, 422);
});

test('token for deactivated account is rejected', async () => {
  const user = { id: 3, name: 'X', role: 'user', active: 0 };
  const app = createApp({ db: fakeDb(user), config, jwtSecret: SECRET });
  const token = jwt.sign({ id: 3, role: 'user' }, SECRET);
  const res = await request(app, 'GET', '/stats', { token });
  assert.strictEqual(res.status, 401);
});
