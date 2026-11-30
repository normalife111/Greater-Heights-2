// End-to-end smoke test against a throwaway database.
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert/strict');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-test-'));
process.env.DATA_DIR = tmp;
delete process.env.PAYSTACK_SECRET_KEY;
delete process.env.ADMIN_PASSWORD;

const app = require('../server');

function client(base) {
  let cookies = {};
  return async (method, url, body, { raw = false } = {}) => {
    const headers = { Cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ') };
    let payload;
    if (body instanceof FormData) payload = body;
    else if (body) { payload = JSON.stringify(body); headers['Content-Type'] = 'application/json'; }
    const res = await fetch(base + url, { method, headers, body: payload, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) {
      const [kv] = c.split(';'); const [k, v] = kv.split('=');
      if (v) cookies[k] = v; else delete cookies[k];
    }
    if (raw) return res;
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
}

(async () => {
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const pub = client(base);
  const admin = client(base);
  const student = client(base);
  let r;

  // public info
  r = await pub('GET', '/api/news'); assert.equal(r.status, 200); assert.equal(r.data.length, 3);
  r = await pub('GET', '/api/site'); assert.equal(r.data.payment_mode, 'test');

  // admission status for seeded application
  r = await pub('POST', '/api/admissions/status', { app_no: 'OAK-2026-0041', dob: '2014-05-12' });
  assert.equal(r.data.status, 'Invited for Exam');
  r = await pub('POST', '/api/admissions/status', { app_no: 'OAK-2026-0041', dob: '2000-01-01' });
  assert.equal(r.status, 404);
  r = await pub('GET', '/api/admissions/letter?app_no=OAK-2026-0042&dob=2011-09-03', null, { raw: true });
  assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'application/pdf');
  assert.equal((await r.arrayBuffer()).byteLength > 1000, true);
  r = await pub('GET', '/api/admissions/letter?app_no=OAK-2026-0041&dob=2014-05-12', null, { raw: true });
  assert.equal(r.status, 403);

  // new application with uploads
  const fd = new FormData();
  Object.entries({ full_name: 'Test Child', dob: '2013-01-02', gender: 'Female', nationality: 'Nigerian', state_of_origin: 'Lagos',
    class_applying: 'JSS 2', academic_session: '2026/2027', previous_school: 'Sample Primary', parent_name: 'Test Parent',
    parent_phone: '08000000000', parent_email: 'p@example.com', home_address: '1 Test Street' }).forEach(([k, v]) => fd.append(k, v));
  fd.append('report_card', new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }), 'report.pdf');
  fd.append('passport', new Blob([fs.readFileSync(path.join(__dirname, '..', 'public', 'img', 'logo.jpg'))], { type: 'image/jpeg' }), 'photo.jpg');
  r = await pub('POST', '/api/admissions', fd);
  assert.equal(r.status, 201, JSON.stringify(r.data)); assert.equal(r.data.app_no, `OAK-${new Date().getFullYear()}-` + (new Date().getFullYear() === 2026 ? '0043' : '0001'));
  const newApp = r.data.app_no;

  // bad upload type rejected
  const bad = new FormData(); bad.append('passport', new Blob(['x'], { type: 'text/plain' }), 'x.txt');
  r = await pub('POST', '/api/admissions', bad); assert.equal(r.status, 400);

  // admin auth
  r = await admin('GET', '/api/admin/stats'); assert.equal(r.status, 401);
  r = await admin('POST', '/api/admin/login', { username: 'admin', password: 'wrong' }); assert.equal(r.status, 401);
  r = await admin('POST', '/api/admin/login', { username: 'admin', password: 'Oakridge@2026' }); assert.equal(r.status, 200); assert.equal(r.data.must_change, true);
  r = await admin('GET', '/api/admin/stats'); assert.equal(r.status, 200); assert.equal(r.data.applications_total, 3);

  // admin manages application
  r = await admin('GET', `/api/admin/applications?q=${newApp}`); const appId = r.data[0].id;
  r = await admin('GET', `/api/admin/applications/${appId}`);
  r = await admin('GET', `/api/admin/uploads/${r.data.passport_file}`, null, { raw: true }); assert.equal(r.status, 200);
  r = await pub('GET', `/api/admin/uploads/anything.jpg`); assert.equal(r.status, 401);
  r = await admin('PATCH', `/api/admin/applications/${appId}`, { status: 'Admitted', admin_note: 'Welcome!' }); assert.equal(r.status, 200);
  r = await admin('POST', `/api/admin/applications/${appId}/enroll`, { class_name: 'JSS 2B', boarding: true });
  assert.equal(r.status, 201); const enrolled = r.data;

  // fees: student login, balance, test payment, receipt
  r = await student('POST', '/api/student/login', { student_id: 'OAK/24/0108', password: 'nope' }); assert.equal(r.status, 401);
  r = await student('POST', '/api/student/login', { student_id: 'oak/24/0108', password: 'student123' }); assert.equal(r.status, 200);
  r = await student('GET', '/api/student/fees?term=First%20Term&session=2026/2027');
  assert.equal(r.data.totalDue, 305000); assert.equal(r.data.outstanding, 305000);
  r = await student('POST', '/api/student/pay', { term: 'First Term', session: '2026/2027', amount: 100000 }); assert.equal(r.status, 200);
  const ref = r.data.reference;
  r = await student('POST', `/api/payments/test/${ref}`, { outcome: 'success' }); assert.equal(r.data.status, 'success');
  r = await student('GET', '/api/student/fees?term=First%20Term&session=2026/2027'); assert.equal(r.data.outstanding, 205000);
  r = await student('GET', `/api/receipt/${ref}`); assert.equal(r.status, 200); assert.ok(r.data.qr.startsWith('data:image/png'));
  r = await pub('GET', `/api/receipt/${ref}`); assert.equal(r.status, 404);
  r = await pub('GET', `/api/receipt/${ref}/verify`); assert.equal(r.data.status, 'success'); assert.equal(r.data.student, 'C****** O*****');

  // boarding student owes boarding fee too
  const s2 = client(base);
  r = await s2('POST', '/api/student/login', { student_id: enrolled.student_id, password: enrolled.password }); assert.equal(r.status, 200);
  r = await s2('GET', '/api/student/fees'); assert.equal(r.data.totalDue, 425000);
  r = await s2('GET', `/api/receipt/${ref}`); assert.equal(r.status, 404);

  // results
  r = await pub('POST', '/api/results/check', { student_id: 'OAK/24/0108', term: 'First Term', session: '2026/2027', pin: '0000-0000-0000' });
  assert.equal(r.status, 401);
  r = await pub('POST', '/api/results/check', { student_id: 'OAK/24/0108', term: 'Second Term', session: '2026/2027', pin: '8849-2019-4432' });
  assert.equal(r.status, 401);
  r = await pub('POST', '/api/results/check', { student_id: 'OAK/24/0108', term: 'First Term', session: '2026/2027', pin: '8849-2019-4432' });
  assert.equal(r.status, 200); assert.equal(r.data.subjects.length, 9); assert.equal(r.data.position, '1st'); assert.equal(r.data.pin_uses_left, 4);
  r = await pub('POST', '/api/results/check', { student_id: enrolled.student_id, term: 'First Term', session: '2026/2027', pin: '8849-2019-4432' });
  assert.equal(r.status, 401); // PIN locked to first student

  // admin: results entry, pins, news, manual payment, settings
  r = await admin('PUT', '/api/admin/results', { student_id: enrolled.student_id, term: 'First Term', session: '2026/2027',
    rows: [{ subject: 'Mathematics', ca: 41, exam: 50 }] });
  assert.equal(r.status, 400);
  r = await admin('PUT', '/api/admin/results', { student_id: enrolled.student_id, term: 'First Term', session: '2026/2027',
    rows: [{ subject: 'Mathematics', ca: 40, exam: 60 }, { subject: 'English Language', ca: 35, exam: 55 }], meta: { teacher_comment: 'Great start' } });
  assert.equal(r.status, 200);
  r = await admin('POST', '/api/admin/pins/generate', { term: 'First Term', session: '2026/2027', count: 3, max_uses: 2 });
  assert.equal(r.data.pins.length, 3); assert.match(r.data.pins[0], /^\d{4}-\d{4}-\d{4}$/);
  r = await pub('POST', '/api/results/check', { student_id: enrolled.student_id, term: 'First Term', session: '2026/2027', pin: r.data.pins[0] });
  assert.equal(r.status, 200); assert.equal(r.data.average, 95);
  r = await admin('POST', '/api/admin/news', { title: 'Hello', body: 'World' }); assert.equal(r.status, 201);
  r = await pub('GET', '/api/news'); assert.equal(r.data.length, 4);
  r = await admin('POST', '/api/admin/payments/manual', { student_id: 'OAK/24/0108', term: 'First Term', session: '2026/2027', amount: 205000, channel: 'cash' });
  assert.equal(r.status, 201);
  r = await student('GET', '/api/student/fees'); assert.equal(r.data.outstanding, 0);
  r = await student('POST', '/api/student/pay', { term: 'First Term', session: '2026/2027' }); assert.equal(r.status, 400);
  r = await admin('PUT', '/api/admin/settings', { current_term: 'Second Term' }); assert.equal(r.status, 200);
  r = await admin('POST', '/api/admin/change-password', { current: 'Oakridge@2026', next: 'NewSecret#2026' }); assert.equal(r.status, 200);
  r = await admin('GET', '/api/admin/me'); assert.equal(r.data.must_change, 0);

  // pages are served
  for (const p of ['/', '/apply', '/admission-status', '/fees', '/results', '/receipt', '/pay-test', '/verify-receipt', '/admin/']) {
    const res = await fetch(base + p); assert.equal(res.status, 200, p);
  }

  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('All smoke tests passed.');
})().catch((e) => { console.error(e); process.exit(1); });
