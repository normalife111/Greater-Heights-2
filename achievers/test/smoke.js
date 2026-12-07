// End-to-end API test against a throwaway database with sample data.
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert/strict');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ach-test-'));
Object.assign(process.env, { DATA_DIR: tmp });
delete process.env.NODE_ENV; delete process.env.WHATSAPP_TOKEN; delete process.env.ADMIN_PASSWORD;
const app = require('../server');
const { db } = require('../db');

function client(base) {
  const jar = {};
  return async (method, url, body, { raw = false } = {}) => {
    const headers = { Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
    let payload;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) { payload = JSON.stringify(body); headers['Content-Type'] = 'application/json'; }
    const res = await fetch(base + url, { method, headers, body: payload });
    for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); const v = kv.slice(i + 1); if (v) jar[kv.slice(0, i)] = v; else delete jar[kv.slice(0, i)]; }
    if (raw) return res;
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
}

(async () => {
  await app.ready;
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = async (who, pw = 'Teacher@2026') => { const c = client(base); const r = await c('POST', '/api/staff/login', { username: who, password: pw }); assert.equal(r.status, 200, who); return c; };
  let r;

  // public
  r = await client(base)('GET', '/api/site'); assert.equal(r.data.name, 'Achievers College'); assert.equal(r.data.whatsapp, '2348108280481');
  for (const p of ['/', '/portal/', '/staff/', '/portal/manifest.webmanifest', '/portal/sw.js', '/img/logo.svg']) assert.equal((await fetch(base + p)).status, 200, p);

  // parent login by phone in any format
  const parent = client(base);
  r = await parent('POST', '/api/parent/login', { phone: '0803 000 0001', password: 'wrong' }); assert.equal(r.status, 401);
  r = await parent('POST', '/api/parent/login', { phone: '+234 803 000 0001', password: 'Parent@2026' }); assert.equal(r.status, 200);
  r = await parent('GET', '/api/parent/me'); assert.equal(r.data.children.length, 2); assert.equal(r.data.phone, '08030000001');
  const tolu = r.data.children.find((c) => c.other_names.startsWith('Tolu'));
  const kunle = r.data.children.find((c) => c.other_names.startsWith('Kunle'));
  r = await parent('GET', `/api/parent/children/${tolu.id}/attendance`); assert.ok(r.data.records.length > 40); assert.ok(r.data.summary.opened > 40);
  r = await parent('GET', `/api/parent/children/${tolu.id}/reports`); assert.equal(r.data.reports.length, 1);
  r = await parent('GET', `/api/parent/children/${tolu.id}/report?session=2026/2027&term=First Term`); assert.equal(r.status, 200); assert.equal(r.data.subjects.length, 12); assert.equal(r.data.student.class_name, 'Primary 6');
  r = await parent('GET', `/api/parent/children/${kunle.id}/reports`); assert.equal(r.data.reports.length, 0, 'JSS 2 not published');
  r = await parent('GET', `/api/parent/children/${kunle.id}/report?session=2026/2027&term=First Term`); assert.equal(r.status, 404);
  const other = (await db.prepare("SELECT id FROM students WHERE admission_no = 'ACH/2021/022'").get()).id;
  r = await parent('GET', `/api/parent/children/${other}/attendance`); assert.equal(r.status, 404, "can't see another family's child");

  // parent starts a conversation; class teacher sees it, other teacher doesn't
  r = await parent('POST', '/api/parent/threads', { student_id: tolu.id, subject: 'Absence next week', body: 'Tolu will miss Monday for a hospital visit.' }); assert.equal(r.status, 201);
  const threadId = r.data.id;
  const p6 = await login('gokon'); const jss = await login('fojo'); const admin = await login('admin', 'Achievers@2026');
  r = await p6('GET', '/api/staff/threads'); assert.ok(r.data.some((t) => t.id === threadId));
  r = await jss('GET', '/api/staff/threads'); assert.ok(!r.data.some((t) => t.id === threadId));
  r = await p6('POST', `/api/staff/threads/${threadId}/messages`, { body: 'Thank you Ma, noted.' }); assert.equal(r.status, 201);
  r = await parent('GET', `/api/parent/threads/${threadId}`); assert.equal(r.data.messages.length, 2);
  r = await parent('POST', `/api/parent/threads/${threadId}/messages`, { body: 'Thanks!' }); assert.equal(r.status, 201);

  // attendance: class teacher only, alerts to parents for non-present
  const p6Class = (await db.prepare("SELECT id FROM classes WHERE name = 'Primary 6'").get()).id;
  const jssClass = (await db.prepare("SELECT id FROM classes WHERE name = 'JSS 2'").get()).id;
  const today = new Date().toISOString().slice(0, 10);
  r = await jss('PUT', '/api/staff/attendance', { class_id: p6Class, date: today, entries: [] }); assert.equal(r.status, 403);
  r = await p6('GET', `/api/staff/attendance?class_id=${p6Class}&date=${today}`); assert.equal(r.data.students.length, 4); assert.equal(r.data.can_edit, true);
  const entries = r.data.students.map((s) => ({ student_id: s.id, status: s.id === tolu.id ? 'sick' : 'present', note: s.id === tolu.id ? 'Malaria' : '' }));
  r = await p6('PUT', '/api/staff/attendance', { class_id: p6Class, date: today, entries }); assert.equal(r.data.alerts, 1);
  r = await p6('PUT', '/api/staff/attendance', { class_id: p6Class, date: today, entries }); assert.equal(r.data.alerts, 0, 'no repeat alert for unchanged status');
  r = await p6('PUT', '/api/staff/attendance', { class_id: p6Class, date: '2099-01-01', entries }); assert.equal(r.status, 400);
  r = await parent('GET', '/api/parent/me'); assert.equal(r.data.children.find((c) => c.id === tolu.id).today, 'sick'); assert.ok(r.data.unread >= 1);
  r = await parent('GET', '/api/parent/notifications'); assert.match(r.data[0].body, /absent \(sick\).*Malaria/);

  // scores: subject teacher only for assigned subjects, maxima enforced, locked when published
  const maths = await login('imusa');
  r = await maths('GET', '/api/staff/score-sheets'); assert.equal(r.data.length, 2); assert.ok(r.data.every((s) => s.subject === 'Mathematics'));
  const jssMaths = r.data.find((s) => s.class_id === jssClass);
  const jssEnglish = (await db.prepare("SELECT id FROM subjects WHERE name = 'English Language' AND level = 'junior'").get()).id;
  r = await maths('GET', `/api/staff/scores?class_id=${jssClass}&subject_id=${jssMaths.subject_id}`); assert.equal(r.data.can_edit, true);
  const kunleRow = { student_id: kunle.id, ca1: 18, ca2: 17, exam: 55 };
  r = await maths('PUT', '/api/staff/scores', { class_id: jssClass, subject_id: jssMaths.subject_id, session: '2026/2027', term: 'First Term', rows: [{ ...kunleRow, exam: 61 }] }); assert.equal(r.status, 400);
  r = await maths('PUT', '/api/staff/scores', { class_id: jssClass, subject_id: jssMaths.subject_id, session: '2026/2027', term: 'First Term', rows: [kunleRow] }); assert.equal(r.status, 200);
  r = await maths('PUT', '/api/staff/scores', { class_id: jssClass, subject_id: jssEnglish, session: '2026/2027', term: 'First Term', rows: [kunleRow] }); assert.equal(r.status, 403);
  r = await maths('PUT', '/api/staff/scores', { class_id: p6Class, subject_id: (await db.prepare("SELECT id FROM subjects WHERE name = 'Mathematics' AND level = 'primary'").get()).id, session: '2026/2027', term: 'First Term', rows: [] });
  assert.equal(r.status, 400, 'Primary 6 is published, so scores are locked');

  // report cards: class teacher comments, principal comments and publishes, parents alerted
  r = await jss('PUT', `/api/staff/reports/student/${kunle.id}/remarks`, { session: '2026/2027', term: 'First Term', teacher_comment: 'Steady progress.', ratings: { Punctuality: 5, Neatness: 9 } });
  assert.equal(r.status, 200);
  r = await p6('PUT', `/api/staff/reports/student/${kunle.id}/remarks`, { session: '2026/2027', term: 'First Term', teacher_comment: 'x' }); assert.equal(r.status, 403);
  const principal = await login('principal');
  r = await principal('PUT', `/api/staff/reports/student/${kunle.id}/remarks`, { session: '2026/2027', term: 'First Term', principal_comment: 'Well done.' }); assert.equal(r.status, 200);
  r = await principal('GET', `/api/staff/reports/student/${kunle.id}?session=2026/2027&term=First Term`);
  assert.equal(r.data.teacher_comment, 'Steady progress.'); assert.equal(r.data.principal_comment, 'Well done.'); assert.deepEqual(r.data.ratings, { Punctuality: 5 });
  assert.equal(r.data.subjects.find((s) => s.subject === 'Mathematics').total, 90); assert.equal(r.data.student.level, 'junior');
  r = await jss('POST', '/api/staff/reports/publish', { class_id: jssClass, session: '2026/2027', term: 'First Term' }); assert.equal(r.status, 403);
  r = await principal('POST', '/api/staff/reports/publish', { class_id: jssClass, session: '2026/2027', term: 'First Term' }); assert.equal(r.status, 200); assert.ok(r.data.alerts >= 1);
  r = await parent('GET', `/api/parent/children/${kunle.id}/report?session=2026/2027&term=First Term`); assert.equal(r.status, 200); assert.equal(r.data.principal_comment, 'Well done.');
  r = await jss('PUT', `/api/staff/reports/student/${kunle.id}/remarks`, { session: '2026/2027', term: 'First Term', teacher_comment: 'change' }); assert.equal(r.status, 400, 'locked after publishing');

  // senior grading uses WAEC scale
  const ss1 = (await db.prepare("SELECT id FROM classes WHERE name = 'SS 1'").get()).id;
  const desk = await login('frontdesk');
  r = await desk('POST', '/api/staff/students', { admission_no: 'ach/2025/100', surname: 'Okoro', other_names: 'Daniel', gender: 'm', class_id: ss1,
    parents: [{ name: 'Mrs Okoro', phone: '08099990000' }, { phone: '0803-000-0001' }] });
  assert.equal(r.status, 201); assert.equal(r.data.parents.length, 2); assert.equal(r.data.parents[0].created, true); assert.equal(r.data.parents[1].created, false, 'existing parent reused');
  const daniel = r.data.id;
  r = await parent('GET', '/api/parent/me'); assert.equal(r.data.children.length, 3, 'sibling linked by phone');
  const phy = (await db.prepare("SELECT id FROM subjects WHERE name = 'Physics' AND level = 'senior'").get()).id;
  r = await admin('PUT', '/api/staff/scores', { class_id: ss1, subject_id: phy, session: '2026/2027', term: 'First Term', rows: [{ student_id: daniel, ca1: 15, ca2: 15, exam: 42 }] }); assert.equal(r.status, 200);
  r = await admin('GET', `/api/staff/reports/student/${daniel}?session=2026/2027&term=First Term`); assert.equal(r.data.subjects[0].grade, 'B2');

  // front desk can't manage staff; admin can; new staff must change password
  r = await desk('POST', '/api/staff/staff', { name: 'X', username: 'xx1', roles: ['admin'] }); assert.equal(r.status, 403);
  r = await admin('POST', '/api/staff/staff', { name: 'Mrs Ada Obi', username: 'aobi', roles: ['subject_teacher'] }); assert.equal(r.status, 201);
  const ada = client(base);
  r = await ada('POST', '/api/staff/login', { username: 'aobi', password: r.data.password }); assert.equal(r.data.must_change, true);

  // CSV import with a bad row rolls back everything
  const csv = 'admission_number,surname,other_names,gender,date_of_birth,class,parent_name,parent_phone\nACH/2025/200,Bello,Amina,Female,02/05/2016,Primary 5,Mr Bello,08011112222\nACH/2025/201,Ade,Tunde,Male,,Primary 99,Mrs Ade,08011113333';
  r = await desk('POST', '/api/staff/students/import', { csv }); assert.equal(r.status, 400); assert.equal(r.data.errors.length, 1);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM students WHERE admission_no = 'ACH/2025/200'").get()).n, 0);
  r = await desk('POST', '/api/staff/students/import', { csv: csv.replace('Primary 99', 'Primary 4') }); assert.equal(r.data.added, 2); assert.equal(r.data.parents.length, 2);
  assert.equal((await db.prepare("SELECT dob FROM students WHERE admission_no = 'ACH/2025/200'").get()).dob, '2016-05-02');

  // messages to a class: one private thread per parent; teachers limited to their classes
  r = await p6('POST', '/api/staff/messages', { to: 'class', class_id: jssClass, subject: 'x', body: 'y' }); assert.equal(r.status, 403);
  r = await p6('POST', '/api/staff/messages', { to: 'all', subject: 'x', body: 'y' }); assert.equal(r.status, 403);
  r = await p6('POST', '/api/staff/messages', { to: 'class', class_id: p6Class, subject: 'Excursion', body: 'Excursion on Friday.' }); assert.equal(r.data.sent, 2);
  r = await desk('POST', '/api/staff/messages', { to: 'all', subject: 'Holiday', body: 'School closes on Friday.' }); assert.ok(r.data.sent >= 4);

  // promote, settings, signature, backup
  r = await admin('PUT', '/api/staff/settings', { term_dates: { start: '2026-12-01', end: '2026-11-01' } }); assert.equal(r.status, 400);
  r = await admin('PUT', '/api/staff/settings', { school_whatsapp: '0810 828 0481', school_phones: '08108280481' }); assert.equal(r.status, 200);
  const fd = new FormData(); fd.append('signature', new Blob([fs.readFileSync(path.join(__dirname, '..', 'public', 'img', 'icon-192.png'))], { type: 'image/png' }), 'sig.png');
  r = await principal('POST', '/api/staff/signature', fd); assert.equal(r.status, 200);
  assert.equal((await parent('GET', '/api/signature', undefined, { raw: true })).status, 200);
  assert.equal((await client(base)('GET', '/api/signature', undefined, { raw: true })).status, 401);
  const res = await admin('GET', '/api/staff/backup', undefined, { raw: true });
  const backup = await res.json(); assert.ok(backup.tables.students.length >= 9); assert.ok(backup.tables.uploads[0].data.length > 100); assert.ok(!('sessions' in backup.tables));
  r = await desk('GET', '/api/staff/backup'); assert.equal(r.status, 403);

  // parent password reset by front desk signs the parent out
  const pid = (await db.prepare("SELECT id FROM parents WHERE phone = '2348030000001'").get()).id;
  r = await desk('POST', `/api/staff/parents/${pid}/reset-password`); assert.equal(r.status, 200);
  r = await parent('GET', '/api/parent/me'); assert.equal(r.status, 401);

  server.close();
  await require('../db').close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('All smoke tests passed.');
})().catch((e) => { console.error(e); process.exit(1); });
