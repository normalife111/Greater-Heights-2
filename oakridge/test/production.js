// Checks production behaviour: no sample data, required admin password,
// no simulated checkout, secure cookies, contact settings and backups.
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert/strict');
const { spawnSync } = require('child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-prod-'));
const baseEnv = { ...process.env, NODE_ENV: 'production', DATA_DIR: tmp };
delete baseEnv.ADMIN_PASSWORD; delete baseEnv.PAYSTACK_SECRET_KEY; delete baseEnv.SEED_SAMPLE_DATA;

// 1. refuses to start without an admin password
let r = spawnSync(process.execPath, ['-e', "require('./server')"], { cwd: path.join(__dirname, '..'), env: baseEnv, encoding: 'utf8' });
assert.equal(r.status, 1); assert.match(r.stderr, /ADMIN_PASSWORD/);
r = spawnSync(process.execPath, ['-e', "require('./server')"], { cwd: path.join(__dirname, '..'), env: { ...baseEnv, ADMIN_PASSWORD: 'short' }, encoding: 'utf8' });
assert.equal(r.status, 1); assert.match(r.stderr, /at least 10/);

Object.assign(process.env, baseEnv, { ADMIN_USERNAME: 'Principal', ADMIN_PASSWORD: 'Strong#Pass2026' });
const app = require('../server');

(async () => {
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { Cookie: cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.getSetCookie();
    if (set.length) { assert.match(set[0], /; Secure/); cookie = set[0].split(';')[0]; }
    return res;
  };
  const json = async (...a) => { const res = await call(...a); return { status: res.status, data: await res.json().catch(() => ({})) }; };

  let x = await json('GET', '/api/news'); assert.equal(x.data.length, 0, 'no sample news');
  x = await json('GET', '/api/site'); assert.equal(x.data.payment_mode, 'offline');
  x = await json('POST', '/api/results/check', { student_id: 'OAK/24/0108', term: 'First Term', session: '2026/2027', pin: '8849-2019-4432' });
  assert.equal(x.status, 401, 'no sample student or PIN');
  x = await json('POST', '/api/admissions/status', { app_no: 'OAK-2026-0041', dob: '2014-05-12' }); assert.equal(x.status, 404);

  x = await json('POST', '/api/admin/login', { username: 'admin', password: 'Oakridge@2026' }); assert.equal(x.status, 401, 'no default password');
  x = await json('POST', '/api/admin/login', { username: 'principal', password: 'Strong#Pass2026' }); assert.equal(x.status, 200); assert.equal(x.data.must_change, false);
  x = await json('GET', '/api/admin/me'); assert.equal(x.data.payment_mode, 'offline');
  x = await json('GET', '/api/admin/stats'); assert.equal(x.data.students, 0); assert.equal(x.data.applications_total, 0);

  x = await json('PUT', '/api/admin/settings', { school_email: 'not-an-email' }); assert.equal(x.status, 400);
  x = await json('PUT', '/api/admin/settings', { school_address: '1 Oak Road, Lekki', school_phone: '+2348000000000', school_email: 'info@example.com' }); assert.equal(x.status, 200);
  x = await json('GET', '/api/site'); assert.equal(x.data.contact.address, '1 Oak Road, Lekki');

  x = await json('POST', '/api/admin/students', { full_name: 'Real Student', class_name: 'JSS 1A', password: 'secret123' });
  const sid = x.data.student_id;
  const res = await call('GET', '/api/admin/backup');
  assert.equal(res.status, 200);
  const buf = Buffer.from(await res.arrayBuffer());
  assert.equal(buf.subarray(0, 15).toString(), 'SQLite format 3');

  cookie = '';
  x = await json('POST', '/api/student/login', { student_id: sid, password: 'secret123' }); assert.equal(x.status, 200);
  x = await json('POST', '/api/student/pay', { term: 'First Term', session: '2026/2027' }); assert.equal(x.status, 503, 'online payment off without Paystack');
  x = await json('POST', '/api/payments/test/ANY', { outcome: 'success' }); assert.equal(x.status, 404, 'no simulated checkout');

  x = await json('GET', '/healthz'); assert.equal(x.data.ok, true);
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('All production tests passed.');
})().catch((e) => { console.error(e); process.exit(1); });
