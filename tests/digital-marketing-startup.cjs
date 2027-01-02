const assert = require('node:assert/strict');
const { registerDigitalMarketing } = require('../backend/digital-marketing.cjs');
const serverSource = require('node:fs').readFileSync(require('node:path').join(__dirname, '../server.js'), 'utf8');
assert.match(serverSource, /registerDigitalMarketing\(app, \{[^\n]*database: checkoutBillDatabase/, 'Server registration must use the available lazy database provider');
(async () => {
  const routes = new Map();
  const app = Object.fromEntries(['get', 'post', 'patch', 'delete'].map(method => [method, (path, ...handlers) => routes.set(method + path, handlers.at(-1))]));
  let calls = 0;
  let fail = false;
  registerDigitalMarketing(app, { auth() {}, database: async () => {
    calls++;
    if (fail) throw Error('Database unavailable');
    return { collection: () => ({ orderBy() { return this; }, limit() { return this; }, get: async () => ({ docs: [] }) }) };
  } });
  assert.equal(calls, 0, 'Registration must not initialize Firestore during API startup');
  const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  const handler = routes.get('get/api/digital-marketing/requests');
  await handler({ user: { role: 'admin' } }, res);
  assert.deepEqual(res.body, { ok: true, requests: [] });
  assert.equal(calls, 1);
  fail = true;
  await handler({ user: { role: 'admin' } }, res);
  assert.equal(res.code, 500);
  assert.equal(res.body.error, 'Database unavailable');
  console.log('PASS: lazy database initialization, request access and isolated database failure');
})().catch(error => { console.error(error); process.exit(1); });
