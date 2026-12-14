// End-to-end API test against a throwaway embedded database with sample data.
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert/strict');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ein-test-'));
Object.assign(process.env, { DATA_DIR: tmp });
delete process.env.NODE_ENV; delete process.env.ADMIN_PASSWORD; delete process.env.DATABASE_URL;
const app = require('../server');

function client(base) {
  const jar = {};
  return async (method, url, body) => {
    const headers = { Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); const v = kv.slice(i + 1); if (v) jar[kv.slice(0, i)] = v; else delete jar[kv.slice(0, i)]; }
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
}

(async () => {
  await app.ready;
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  let r;

  for (const p of ['/', '/admin/', '/portal/', '/css/app.css', '/js/admin.js', '/js/portal.js', '/img/logo.png', '/healthz']) assert.equal((await fetch(base + p)).status, 200, p);

  // public forms
  const anon = client(base);
  r = await anon('POST', '/api/register', { name: 'Ngozi Test', school: 'Bright Future School' }); assert.equal(r.status, 400);
  const form = { name: 'Ngozi Test', school: 'Bright Future School', address: '1 Test Road', city: 'Ibadan', state: 'Oyo', phone: '0803 111 2222',
    email: 'Bright@Example.com', year: '2010', eps: '', package: 'Premium Partnership', 'date-owner': '2027-01-05', 'date-admin': '', 'date-teachers': '', 'date-parents': '', teachers: '30' };
  r = await anon('POST', '/api/register', form); assert.equal(r.status, 201); assert.match(r.data.reference, /^EIN-\d{4}$/);
  r = await anon('POST', '/api/register', { ...form, website: 'spam' }); assert.equal(r.status, 201); // honeypot: accepted but not saved
  r = await anon('POST', '/api/enquiry', { school: 'Hill School', person: 'Ade', pkg: 'Standard Partnership (₦100,000 per term)' }); assert.equal(r.status, 201);

  // nothing private without a login
  for (const u of ['/api/admin/me', '/api/admin/schools', '/api/school/me']) assert.equal((await anon('GET', u)).status, 401, u);

  // admin: first login must change password
  const admin = client(base);
  r = await admin('POST', '/api/admin/login', { username: 'admin', password: 'wrong' }); assert.equal(r.status, 401);
  r = await admin('POST', '/api/admin/login', { username: 'ADMIN', password: 'EinAdmin@2026' }); assert.equal(r.status, 200); assert.equal(r.data.must_change, true);
  r = await admin('POST', '/api/admin/change-password', { current: 'EinAdmin@2026', next: 'short' }); assert.equal(r.status, 400);
  r = await admin('POST', '/api/admin/change-password', { current: 'EinAdmin@2026', next: 'NewAdminPass2026' }); assert.equal(r.status, 200);
  r = await admin('GET', '/api/admin/me'); assert.equal(r.data.must_change, false);

  // registrations → approve → school login
  r = await admin('GET', '/api/admin/registrations?status=new');
  const reg = r.data.find((x) => x.school_name === 'Bright Future School'); assert.ok(reg);
  assert.equal(r.data.filter((x) => x.school_name === 'Bright Future School').length, 1, 'honeypot submission not saved');
  assert.equal(reg.email, 'bright@example.com'); assert.equal(reg.package, 'Premium Partnership');
  r = await admin('POST', `/api/admin/registrations/${reg.id}/approve`); assert.equal(r.status, 201);
  const { id: schoolId, password: temp } = r.data; assert.ok(temp);
  r = await admin('POST', `/api/admin/registrations/${reg.id}/approve`); assert.equal(r.status, 400);

  // admin fills in payments and a class
  r = await admin('POST', `/api/admin/schools/${schoolId}/accounts`, { session_label: '2026/2027 Second Term', amount: '200,000', paid: '150000', outstanding: '50000', balance: '0' }); assert.equal(r.status, 201);
  r = await admin('POST', `/api/admin/schools/${schoolId}/accounts`, { session_label: '2026/2027 Second Term', amount: 1 }); assert.equal(r.status, 400); // duplicate
  r = await admin('POST', '/api/admin/classes', { school_id: String(schoolId), title: 'Teachers’ Training', starts_at: '2099-02-01T10:00', link: 'https://meet.google.com/abc-defg-hij' }); assert.equal(r.status, 201);
  r = await admin('POST', '/api/admin/classes', { school_id: 'all', title: 'Bad link', starts_at: '2099-02-01T10:00', link: 'javascript:alert(1)' }); assert.equal(r.status, 400);
  r = await admin('POST', '/api/admin/classes', { school_id: 'all', title: 'Parents’ Training', starts_at: '2099-03-01T16:00', link: '' }); assert.equal(r.status, 201);
  r = await admin('GET', '/api/admin/dashboard'); assert.ok(r.data.outstanding >= 50000); assert.equal(r.data.open_enquiries, 1);

  // school portal
  const school = client(base);
  r = await school('POST', '/api/school/login', { email: 'bright@example.com', password: temp }); assert.equal(r.status, 200); assert.equal(r.data.must_change, true);
  r = await school('POST', '/api/school/change-password', { current: temp, next: 'SchoolPass2026' }); assert.equal(r.status, 200);
  r = await school('GET', '/api/school/me');
  assert.equal(r.data.name, 'Bright Future School');
  assert.deepEqual(r.data.accounts.map((a) => [a.amount, a.paid, a.outstanding, a.balance]), [[200000, 150000, 50000, 0]]);
  assert.deepEqual(r.data.classes.map((c) => c.title), ['School Owners’ Training', 'Teachers’ Training', 'Parents’ Training']); // soonest first
  assert.equal(r.data.classes[1].link, 'https://meet.google.com/abc-defg-hij');
  assert.ok(!('password_hash' in r.data));
  assert.equal((await school('GET', '/api/admin/schools')).status, 401, 'schools cannot use the admin API');

  // the sample school does not see Bright Future's own class
  const other = client(base);
  r = await other('POST', '/api/school/login', { email: 'school@example.com', password: 'School@2026' }); assert.equal(r.status, 200);
  r = await other('GET', '/api/school/me'); assert.ok(!r.data.classes.some((c) => c.title === 'Teachers’ Training')); assert.ok(r.data.classes.some((c) => c.title === 'Parents’ Training'));

  // switching off a school ends its session; reset gives a new temp password
  r = await admin('POST', `/api/admin/schools/${schoolId}/active`, { active: false }); assert.equal(r.status, 200);
  assert.equal((await school('GET', '/api/school/me')).status, 401);
  await admin('POST', `/api/admin/schools/${schoolId}/active`, { active: true });
  r = await admin('POST', `/api/admin/schools/${schoolId}/reset-password`); assert.ok(r.data.password);
  assert.equal((await client(base)('POST', '/api/school/login', { email: 'bright@example.com', password: 'SchoolPass2026' })).status, 401);

  // admin users
  r = await admin('POST', '/api/admin/admins', { name: 'Second Admin', username: 'second' }); assert.equal(r.status, 201);
  const second = client(base);
  r = await second('POST', '/api/admin/login', { username: 'second', password: r.data.password }); assert.equal(r.data.must_change, true);

  server.close();
  console.log('All checks passed.');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
