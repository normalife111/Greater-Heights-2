// Production behaviour: required admin password, no sample people, real school details, secure cookies.
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert/strict');
const { spawnSync } = require('child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ach-prod-'));
const env = { ...process.env, NODE_ENV: 'production', DATA_DIR: tmp };
delete env.ADMIN_PASSWORD; delete env.SEED_SAMPLE_DATA; delete env.WHATSAPP_TOKEN;
const start = (extra) => spawnSync(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...env, ...extra }, encoding: 'utf8' });
let r = start({}); assert.equal(r.status, 1); assert.match(r.stderr, /ADMIN_PASSWORD/);
r = start({ ADMIN_PASSWORD: 'short' }); assert.equal(r.status, 1); assert.match(r.stderr, /at least 10/);

Object.assign(process.env, env, { ADMIN_USERNAME: 'Proprietor', ADMIN_PASSWORD: 'Strong#Pass2026' });
const app = require('../server');
const { db } = require('../db');

(async () => {
  await app.ready;
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { Cookie: cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.getSetCookie();
    if (set.length) { assert.match(set[0], /; Secure/); cookie = set[0].split(';')[0]; }
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM students').get()).n, 0);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM parents').get()).n, 0);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM staff').get()).n, 1);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM classes').get()).n, 12);
  let x = await call('GET', '/api/site'); assert.equal(x.data.address, '11, Joseph Ajayi, Morogbo, Lagos.'); assert.equal(x.data.principal, 'Odunski Babalola');
  x = await call('POST', '/api/staff/login', { username: 'admin', password: 'Achievers@2026' }); assert.equal(x.status, 401, 'no default password');
  x = await call('POST', '/api/staff/login', { username: 'principal', password: 'Teacher@2026' }); assert.equal(x.status, 401, 'no sample staff');
  x = await call('POST', '/api/staff/login', { username: 'proprietor', password: 'Strong#Pass2026' }); assert.equal(x.status, 200); assert.equal(x.data.must_change, false);
  x = await call('GET', '/api/staff/me'); assert.deepEqual(x.data.roles, ['admin']); assert.equal(x.data.classes.length, 12);
  x = await call('GET', '/api/staff/settings'); assert.equal(x.data.whatsapp_connected, false); assert.deepEqual(x.data.term_dates, {});
  x = await call('GET', '/healthz'); assert.equal(x.data.ok, true);
  server.close();
  await require('../db').close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('All production tests passed.');
})().catch((e) => { console.error(e); process.exit(1); });
