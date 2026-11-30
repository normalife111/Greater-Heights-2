const express = require('express');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { db, hashPassword, verifyPassword, getSetting, setSetting, tx, DATA_DIR } = require('../db');
const { startSession, endSession, requireAdmin, rateLimit } = require('../lib/auth');
const S = require('../lib/school');

const router = express.Router();
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');

const int = (v, d = 0) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : d);
const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
const validSession = (s) => /^\d{4}\/\d{4}$/.test(s || '');
const bad = (res, msg) => res.status(400).json({ error: msg });

// ---------- auth ----------
router.post('/login', rateLimit('admin-login', 8), (req, res) => {
  const a = db.prepare('SELECT * FROM admins WHERE username = ?').get(str(req.body.username, 60).toLowerCase());
  if (!a || !verifyPassword(req.body.password || '', a.password_hash)) return res.status(401).json({ error: 'Incorrect username or password.' });
  startSession(req, res, 'admin', a.id);
  res.json({ ok: true, must_change: Boolean(a.must_change) });
});

router.post('/logout', (req, res) => { endSession(req, res, 'admin'); res.json({ ok: true }); });

router.use(requireAdmin);

const paymentMode = () => (process.env.PAYSTACK_SECRET_KEY ? 'paystack' : process.env.NODE_ENV === 'production' ? 'offline' : 'test');
router.get('/me', (req, res) => res.json({ ...req.admin, payment_mode: paymentMode() }));

// Download a full copy of the database (applications, students, payments, results, news).
router.get('/backup', (req, res) => {
  const file = path.join(os.tmpdir(), `oakridge-backup-${process.pid}-${Date.now()}.db`);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  const stamp = new Date().toISOString().slice(0, 10);
  res.download(file, `oakridge-backup-${stamp}.db`, () => fs.unlink(file, () => {}));
});

router.post('/change-password', (req, res) => {
  const a = db.prepare('SELECT * FROM admins WHERE id = ?').get(req.admin.id);
  if (!verifyPassword(req.body.current || '', a.password_hash)) return bad(res, 'Current password is incorrect.');
  const next = String(req.body.next || '');
  if (next.length < 8) return bad(res, 'New password must be at least 8 characters.');
  db.prepare('UPDATE admins SET password_hash = ?, must_change = 0 WHERE id = ?').run(hashPassword(next), a.id);
  res.json({ ok: true });
});

router.get('/admins', (req, res) => res.json(db.prepare('SELECT id, username, name, created_at FROM admins ORDER BY id').all()));

router.post('/admins', (req, res) => {
  const username = str(req.body.username, 60).toLowerCase();
  const name = str(req.body.name, 100);
  const password = String(req.body.password || '');
  if (!/^[a-z0-9._-]{3,60}$/.test(username)) return bad(res, 'Username must be 3+ characters: letters, numbers, dot, dash or underscore.');
  if (!name) return bad(res, 'Name is required.');
  if (password.length < 8) return bad(res, 'Password must be at least 8 characters.');
  try {
    db.prepare('INSERT INTO admins (username, name, password_hash, must_change) VALUES (?, ?, ?, 1)').run(username, name, hashPassword(password));
  } catch (e) { return bad(res, 'That username is already taken.'); }
  res.status(201).json({ ok: true });
});

router.delete('/admins/:id', (req, res) => {
  if (int(req.params.id) === req.admin.id) return bad(res, "You can't remove your own account.");
  db.prepare('DELETE FROM admins WHERE id = ?').run(int(req.params.id));
  db.prepare("DELETE FROM sessions WHERE kind = 'admin' AND subject_id = ?").run(int(req.params.id));
  res.json({ ok: true });
});

// ---------- dashboard ----------
router.get('/stats', (req, res) => {
  const term = getSetting('current_term');
  const session = getSetting('current_session');
  const byStatus = Object.fromEntries(S.APP_STATUSES.map((s) => [s, 0]));
  db.prepare('SELECT status, COUNT(*) AS n FROM applications GROUP BY status').all().forEach((r) => { byStatus[r.status] = r.n; });
  const students = db.prepare('SELECT * FROM students').all();
  let expected = 0; let collected = 0; let fullyPaid = 0;
  for (const st of students) {
    const f = S.feeSummary(st, term, session);
    expected += f.totalDue; collected += f.paid; if (f.outstanding === 0) fullyPaid++;
  }
  res.json({
    term, session,
    applications: byStatus,
    applications_total: Object.values(byStatus).reduce((a, b) => a + b, 0),
    students: students.length,
    fees: { expected, collected, outstanding: Math.max(0, expected - collected), fully_paid: fullyPaid },
    news: db.prepare('SELECT COUNT(*) AS n FROM news').get().n,
    pins_unused: db.prepare('SELECT COUNT(*) AS n FROM result_pins WHERE uses = 0 AND term = ? AND academic_session = ?').get(term, session).n,
    recent_applications: db.prepare('SELECT id, app_no, full_name, class_applying, status, created_at FROM applications ORDER BY id DESC LIMIT 6').all(),
    recent_payments: db.prepare(`SELECT p.reference, p.amount, p.status, p.channel, p.created_at, s.full_name, s.student_id FROM payments p
      JOIN students s ON s.id = p.student_id ORDER BY p.id DESC LIMIT 6`).all(),
  });
});

// ---------- admissions ----------
router.get('/applications', (req, res) => {
  let sql = 'SELECT id, app_no, full_name, class_applying, academic_session, parent_name, parent_phone, status, created_at FROM applications WHERE 1=1';
  const args = [];
  if (S.APP_STATUSES.includes(req.query.status)) { sql += ' AND status = ?'; args.push(req.query.status); }
  if (req.query.q) { sql += ' AND (app_no LIKE ? OR full_name LIKE ? OR parent_name LIKE ?)'; const q = `%${str(req.query.q, 80)}%`; args.push(q, q, q); }
  res.json(db.prepare(sql + ' ORDER BY id DESC').all(...args));
});

router.get('/applications/:id', (req, res) => {
  const a = db.prepare('SELECT * FROM applications WHERE id = ?').get(int(req.params.id));
  if (!a) return res.status(404).json({ error: 'Application not found.' });
  res.json(a);
});

router.patch('/applications/:id', (req, res) => {
  const a = db.prepare('SELECT * FROM applications WHERE id = ?').get(int(req.params.id));
  if (!a) return res.status(404).json({ error: 'Application not found.' });
  const status = req.body.status ?? a.status;
  if (!S.APP_STATUSES.includes(status)) return bad(res, 'Invalid status.');
  const examDate = req.body.exam_date === undefined ? a.exam_date : (str(req.body.exam_date, 20) || null);
  const note = req.body.admin_note === undefined ? a.admin_note : str(req.body.admin_note, 1000);
  db.prepare("UPDATE applications SET status = ?, exam_date = ?, admin_note = ?, updated_at = datetime('now') WHERE id = ?")
    .run(status, examDate, note, a.id);
  res.json({ ok: true });
});

router.delete('/applications/:id', (req, res) => {
  const a = db.prepare('SELECT * FROM applications WHERE id = ?').get(int(req.params.id));
  if (!a) return res.status(404).json({ error: 'Application not found.' });
  for (const f of [a.report_card_file, a.passport_file]) if (f) fs.unlink(path.join(UPLOAD_DIR, f), () => {});
  db.prepare('DELETE FROM applications WHERE id = ?').run(a.id);
  res.json({ ok: true });
});

// Turn an admitted applicant into an enrolled student
router.post('/applications/:id/enroll', (req, res) => {
  const a = db.prepare('SELECT * FROM applications WHERE id = ?').get(int(req.params.id));
  if (!a) return res.status(404).json({ error: 'Application not found.' });
  if (a.status !== 'Admitted') return bad(res, 'Only admitted applicants can be enrolled.');
  const className = str(req.body.class_name, 20) || `${a.class_applying}A`;
  const password = S.tempPassword();
  const studentId = S.nextStudentId();
  db.prepare('INSERT INTO students (student_id, full_name, class_name, boarding, parent_email, password_hash) VALUES (?, ?, ?, ?, ?, ?)')
    .run(studentId, a.full_name, className, req.body.boarding ? 1 : 0, a.parent_email, hashPassword(password));
  const note = `${a.admin_note ? a.admin_note + '\n' : ''}Enrolled as ${studentId}.`;
  db.prepare("UPDATE applications SET admin_note = ?, updated_at = datetime('now') WHERE id = ?").run(note, a.id);
  res.status(201).json({ student_id: studentId, password });
});

router.get('/uploads/:file', (req, res) => {
  const file = path.basename(req.params.file);
  const owned = db.prepare('SELECT 1 FROM applications WHERE report_card_file = ? OR passport_file = ?').get(file, file);
  const full = path.join(UPLOAD_DIR, file);
  if (!owned || !fs.existsSync(full)) return res.status(404).send('File not found.');
  res.sendFile(full);
});

// ---------- students ----------
router.get('/students', (req, res) => {
  let sql = 'SELECT id, student_id, full_name, class_name, boarding, parent_email, created_at FROM students WHERE 1=1';
  const args = [];
  if (req.query.q) { const q = `%${str(req.query.q, 80)}%`; sql += ' AND (student_id LIKE ? OR full_name LIKE ? OR class_name LIKE ?)'; args.push(q, q, q); }
  res.json(db.prepare(sql + ' ORDER BY class_name, full_name').all(...args));
});

router.post('/students', (req, res) => {
  const fullName = str(req.body.full_name, 120);
  const className = str(req.body.class_name, 20);
  if (!fullName || !className) return bad(res, 'Full name and class are required.');
  const studentId = str(req.body.student_id, 20).toUpperCase() || S.nextStudentId();
  const password = String(req.body.password || '') || S.tempPassword();
  if (password.length < 6) return bad(res, 'Password must be at least 6 characters.');
  try {
    db.prepare('INSERT INTO students (student_id, full_name, class_name, boarding, parent_email, password_hash) VALUES (?, ?, ?, ?, ?, ?)')
      .run(studentId, fullName, className, req.body.boarding ? 1 : 0, str(req.body.parent_email, 120) || null, hashPassword(password));
  } catch (e) { return bad(res, 'That Student ID already exists.'); }
  res.status(201).json({ student_id: studentId, password });
});

router.patch('/students/:id', (req, res) => {
  const st = db.prepare('SELECT * FROM students WHERE id = ?').get(int(req.params.id));
  if (!st) return res.status(404).json({ error: 'Student not found.' });
  db.prepare('UPDATE students SET full_name = ?, class_name = ?, boarding = ?, parent_email = ? WHERE id = ?').run(
    str(req.body.full_name ?? st.full_name, 120) || st.full_name,
    str(req.body.class_name ?? st.class_name, 20) || st.class_name,
    req.body.boarding === undefined ? st.boarding : (req.body.boarding ? 1 : 0),
    req.body.parent_email === undefined ? st.parent_email : (str(req.body.parent_email, 120) || null),
    st.id);
  res.json({ ok: true });
});

router.post('/students/:id/reset-password', (req, res) => {
  const st = db.prepare('SELECT id FROM students WHERE id = ?').get(int(req.params.id));
  if (!st) return res.status(404).json({ error: 'Student not found.' });
  const password = S.tempPassword();
  db.prepare('UPDATE students SET password_hash = ? WHERE id = ?').run(hashPassword(password), st.id);
  db.prepare("DELETE FROM sessions WHERE kind = 'student' AND subject_id = ?").run(st.id);
  res.json({ password });
});

router.delete('/students/:id', (req, res) => {
  db.prepare('DELETE FROM students WHERE id = ?').run(int(req.params.id));
  res.json({ ok: true });
});

// ---------- fees & payments ----------
router.get('/fee-items', (req, res) => res.json(db.prepare('SELECT * FROM fee_items ORDER BY sort, id').all()));

router.put('/fee-items', (req, res) => {
  const items = Array.isArray(req.body.items) ? req.body.items : [];
  if (!items.length) return bad(res, 'At least one fee item is required.');
  for (const i of items) {
    if (!str(i.name, 80)) return bad(res, 'Every fee item needs a name.');
    if (int(i.amount, -1) < 0) return bad(res, 'Fee amounts must be zero or more.');
  }
  tx(() => {
    db.prepare('DELETE FROM fee_items').run();
    const ins = db.prepare('INSERT INTO fee_items (name, amount, boarding_only, sort) VALUES (?, ?, ?, ?)');
    items.forEach((i, idx) => ins.run(str(i.name, 80), int(i.amount), i.boarding_only ? 1 : 0, idx + 1));
  });
  res.json({ ok: true });
});

router.get('/payments', (req, res) => {
  let sql = `SELECT p.id, p.reference, p.amount, p.status, p.channel, p.term, p.academic_session, p.note, p.paid_at, p.created_at,
    s.student_id, s.full_name, s.class_name FROM payments p JOIN students s ON s.id = p.student_id WHERE 1=1`;
  const args = [];
  if (req.query.status) { sql += ' AND p.status = ?'; args.push(str(req.query.status, 20)); }
  if (req.query.term) { sql += ' AND p.term = ?'; args.push(str(req.query.term, 20)); }
  if (req.query.session) { sql += ' AND p.academic_session = ?'; args.push(str(req.query.session, 20)); }
  if (req.query.q) { const q = `%${str(req.query.q, 80)}%`; sql += ' AND (p.reference LIKE ? OR s.student_id LIKE ? OR s.full_name LIKE ?)'; args.push(q, q, q); }
  res.json(db.prepare(sql + ' ORDER BY p.id DESC LIMIT 500').all(...args));
});

router.post('/payments/manual', (req, res) => {
  const st = db.prepare('SELECT * FROM students WHERE student_id = ?').get(str(req.body.student_id, 20).toUpperCase());
  if (!st) return bad(res, 'Student ID not found.');
  const { term, session } = req.body;
  if (!S.TERMS.includes(term) || !validSession(session)) return bad(res, 'Select a valid term and session.');
  const amount = int(req.body.amount);
  if (amount <= 0) return bad(res, 'Enter a valid amount.');
  const channel = ['cash', 'bank transfer', 'pos'].includes(req.body.channel) ? req.body.channel : 'bank transfer';
  const reference = S.newPaymentRef();
  db.prepare(`INSERT INTO payments (reference, student_id, term, academic_session, amount, status, channel, note, paid_at)
    VALUES (?, ?, ?, ?, ?, 'success', ?, ?, datetime('now'))`)
    .run(reference, st.id, term, session, amount, channel, `Recorded by ${req.admin.username}. ${str(req.body.note, 200)}`.trim());
  res.status(201).json({ reference });
});

router.get('/fee-status', (req, res) => {
  const term = req.query.term || getSetting('current_term');
  const session = req.query.session || getSetting('current_session');
  const students = db.prepare('SELECT * FROM students ORDER BY class_name, full_name').all();
  res.json(students.map((st) => {
    const f = S.feeSummary(st, term, session);
    return { student_id: st.student_id, full_name: st.full_name, class_name: st.class_name, boarding: st.boarding, due: f.totalDue, paid: f.paid, outstanding: f.outstanding };
  }));
});

// ---------- results ----------
router.get('/results', (req, res) => {
  const st = db.prepare('SELECT * FROM students WHERE student_id = ?').get(str(req.query.student_id, 20).toUpperCase());
  if (!st) return res.status(404).json({ error: 'Student ID not found.' });
  const { term, session } = req.query;
  if (!S.TERMS.includes(term) || !validSession(session)) return bad(res, 'Select a valid term and session.');
  const rows = db.prepare('SELECT subject, ca, exam FROM results WHERE student_id = ? AND term = ? AND academic_session = ? ORDER BY id').all(st.id, term, session);
  const meta = db.prepare('SELECT attendance, teacher_comment, principal_comment, published FROM result_meta WHERE student_id = ? AND term = ? AND academic_session = ?')
    .get(st.id, term, session) || { attendance: '', teacher_comment: '', principal_comment: '', published: 1 };
  res.json({ student: { student_id: st.student_id, full_name: st.full_name, class_name: st.class_name }, rows, meta, sheet: S.resultSheet(st, term, session) });
});

router.put('/results', (req, res) => {
  const st = db.prepare('SELECT * FROM students WHERE student_id = ?').get(str(req.body.student_id, 20).toUpperCase());
  if (!st) return res.status(404).json({ error: 'Student ID not found.' });
  const { term, session } = req.body;
  if (!S.TERMS.includes(term) || !validSession(session)) return bad(res, 'Select a valid term and session.');
  const rows = (Array.isArray(req.body.rows) ? req.body.rows : []).filter((r) => str(r.subject, 80));
  for (const r of rows) {
    const ca = int(r.ca, -1); const exam = int(r.exam, -1);
    if (ca < 0 || ca > 40) return bad(res, `${r.subject}: CA score must be between 0 and 40.`);
    if (exam < 0 || exam > 60) return bad(res, `${r.subject}: Exam score must be between 0 and 60.`);
  }
  const names = rows.map((r) => str(r.subject, 80).toLowerCase());
  if (new Set(names).size !== names.length) return bad(res, 'Each subject can only appear once.');
  tx(() => {
    db.prepare('DELETE FROM results WHERE student_id = ? AND term = ? AND academic_session = ?').run(st.id, term, session);
    const ins = db.prepare('INSERT INTO results (student_id, term, academic_session, subject, ca, exam) VALUES (?, ?, ?, ?, ?, ?)');
    rows.forEach((r) => ins.run(st.id, term, session, str(r.subject, 80), int(r.ca), int(r.exam)));
    const m = req.body.meta || {};
    db.prepare(`INSERT INTO result_meta (student_id, term, academic_session, attendance, teacher_comment, principal_comment, published)
      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(student_id, term, academic_session) DO UPDATE SET
      attendance = excluded.attendance, teacher_comment = excluded.teacher_comment, principal_comment = excluded.principal_comment, published = excluded.published`)
      .run(st.id, term, session, str(m.attendance, 40), str(m.teacher_comment, 500), str(m.principal_comment, 500), m.published === false || m.published === 0 ? 0 : 1);
  });
  res.json({ ok: true });
});

// ---------- result PINs ----------
router.get('/pins', (req, res) => {
  let sql = `SELECT p.id, p.pin, p.term, p.academic_session, p.uses, p.max_uses, p.created_at, s.student_id FROM result_pins p
    LEFT JOIN students s ON s.id = p.student_id WHERE 1=1`;
  const args = [];
  if (req.query.term) { sql += ' AND p.term = ?'; args.push(str(req.query.term, 20)); }
  if (req.query.session) { sql += ' AND p.academic_session = ?'; args.push(str(req.query.session, 20)); }
  res.json(db.prepare(sql + ' ORDER BY p.id DESC LIMIT 2000').all(...args));
});

router.post('/pins/generate', (req, res) => {
  const { term, session } = req.body;
  const count = int(req.body.count, 0);
  const maxUses = int(req.body.max_uses, 5);
  if (!S.TERMS.includes(term) || !validSession(session)) return bad(res, 'Select a valid term and session.');
  if (count < 1 || count > 500) return bad(res, 'You can generate between 1 and 500 PINs at a time.');
  if (maxUses < 1 || maxUses > 20) return bad(res, 'Max uses must be between 1 and 20.');
  const created = [];
  tx(() => {
    const ins = db.prepare('INSERT OR IGNORE INTO result_pins (pin, term, academic_session, max_uses) VALUES (?, ?, ?, ?)');
    while (created.length < count) {
      const pin = S.newPin();
      if (ins.run(pin, term, session, maxUses).changes) created.push(pin);
    }
  });
  res.status(201).json({ pins: created });
});

router.delete('/pins/:id', (req, res) => {
  db.prepare('DELETE FROM result_pins WHERE id = ?').run(int(req.params.id));
  res.json({ ok: true });
});

// ---------- news ----------
router.get('/news', (req, res) => res.json(db.prepare('SELECT * FROM news ORDER BY published_on DESC, id DESC').all()));

function newsFields(b) {
  const title = str(b.title, 200); const body = str(b.body, 5000);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(b.published_on || '') ? b.published_on : new Date().toISOString().slice(0, 10);
  return { title, body, date, published: b.is_published === false || b.is_published === 0 ? 0 : 1 };
}

router.post('/news', (req, res) => {
  const n = newsFields(req.body);
  if (!n.title || !n.body) return bad(res, 'Title and body are required.');
  const info = db.prepare('INSERT INTO news (title, body, published_on, is_published) VALUES (?, ?, ?, ?)').run(n.title, n.body, n.date, n.published);
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

router.put('/news/:id', (req, res) => {
  const n = newsFields(req.body);
  if (!n.title || !n.body) return bad(res, 'Title and body are required.');
  db.prepare('UPDATE news SET title = ?, body = ?, published_on = ?, is_published = ? WHERE id = ?').run(n.title, n.body, n.date, n.published, int(req.params.id));
  res.json({ ok: true });
});

router.delete('/news/:id', (req, res) => {
  db.prepare('DELETE FROM news WHERE id = ?').run(int(req.params.id));
  res.json({ ok: true });
});

// ---------- settings ----------
router.get('/settings', (req, res) => res.json({
  current_session: getSetting('current_session'),
  current_term: getSetting('current_term'),
  admissions_open: getSetting('admissions_open') === '1',
  school_address: getSetting('school_address', ''),
  school_phone: getSetting('school_phone', ''),
  school_email: getSetting('school_email', ''),
  school_whatsapp: getSetting('school_whatsapp', ''),
}));

router.put('/settings', (req, res) => {
  const { current_session: session, current_term: term } = req.body;
  if (session !== undefined && !validSession(session)) return bad(res, 'Session must look like 2026/2027.');
  if (term !== undefined && !S.TERMS.includes(term)) return bad(res, 'Invalid term.');
  if (session !== undefined) setSetting('current_session', session);
  if (term !== undefined) setSetting('current_term', term);
  if (req.body.admissions_open !== undefined) setSetting('admissions_open', req.body.admissions_open ? '1' : '0');
  if (req.body.school_email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(req.body.school_email)) return bad(res, 'Enter a valid school email address.');
  for (const k of ['school_address', 'school_phone', 'school_email', 'school_whatsapp']) {
    if (req.body[k] !== undefined) setSetting(k, str(req.body[k], 200));
  }
  res.json({ ok: true });
});

module.exports = router;
