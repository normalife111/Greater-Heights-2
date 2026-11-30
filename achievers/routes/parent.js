const express = require('express');
const { db, verifyPassword, hashPassword } = require('../db');
const { startSession, endSession, requireParent, rateLimit } = require('../lib/auth');
const S = require('../lib/school');

const router = express.Router();
const str = (v, max = 2000) => String(v ?? '').trim().slice(0, max);
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });

router.post('/login', rateLimit('parent-login', 10), (req, res) => {
  const phone = S.normalizePhone(req.body.phone);
  const p = phone && db.prepare('SELECT * FROM parents WHERE phone = ?').get(phone);
  if (!p || !verifyPassword(req.body.password || '', p.password_hash)) return bad(res, 'Incorrect phone number or password.', 401);
  startSession(req, res, 'parent', p.id);
  res.json({ ok: true, must_change: Boolean(p.must_change) });
});

router.post('/logout', (req, res) => { endSession(req, res, 'parent'); res.json({ ok: true }); });

router.use(requireParent);

function myChildren(parentId) {
  return db.prepare(`SELECT s.id, s.admission_no, s.surname, s.other_names, s.gender, s.class_id, c.name AS class_name, c.level
    FROM students s JOIN student_parents sp ON sp.student_id = s.id LEFT JOIN classes c ON c.id = s.class_id
    WHERE sp.parent_id = ? AND s.active = 1 ORDER BY s.other_names`).all(parentId);
}
function ownChild(req, res) {
  const kid = myChildren(req.parent.id).find((k) => k.id === Number(req.params.id));
  if (!kid) { bad(res, 'Child not found.', 404); return null; }
  return kid;
}

router.get('/me', (req, res) => {
  const { session, term } = S.current();
  const today = new Date().toISOString().slice(0, 10);
  const children = myChildren(req.parent.id).map((k) => {
    const att = db.prepare('SELECT status FROM attendance WHERE student_id = ? AND date = ?').get(k.id, today);
    return { ...k, name: `${k.other_names} ${k.surname}`, today: att ? att.status : null, attendance: S.attendanceSummary(k.id, k.class_id, session, term) };
  });
  const unread = db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE parent_id = ? AND read_at IS NULL').get(req.parent.id).n;
  const unreadMessages = db.prepare('SELECT COALESCE(SUM(parent_unread), 0) AS n FROM threads WHERE parent_id = ?').get(req.parent.id).n;
  res.json({ ...req.parent, phone: S.localPhone(req.parent.phone), children, session, term, unread, unread_messages: unreadMessages });
});

router.post('/change-password', (req, res) => {
  const p = db.prepare('SELECT * FROM parents WHERE id = ?').get(req.parent.id);
  if (!verifyPassword(req.body.current || '', p.password_hash)) return bad(res, 'Your current password is incorrect.');
  const next = String(req.body.next || '');
  if (next.length < 6) return bad(res, 'Choose a password of at least 6 characters.');
  db.prepare('UPDATE parents SET password_hash = ?, must_change = 0 WHERE id = ?').run(hashPassword(next), p.id);
  res.json({ ok: true });
});

// ---------- attendance ----------
router.get('/children/:id/attendance', (req, res) => {
  const kid = ownChild(req, res); if (!kid) return;
  const session = req.query.session || S.current().session;
  const term = S.TERMS.includes(req.query.term) ? req.query.term : S.current().term;
  const d = S.termDates(session, term);
  const records = db.prepare('SELECT date, status FROM attendance WHERE student_id = ? AND date BETWEEN ? AND ? ORDER BY date DESC LIMIT 200')
    .all(kid.id, d.start || '0000-00-00', d.end || '9999-12-31');
  res.json({ child: kid, session, term, summary: S.attendanceSummary(kid.id, kid.class_id, session, term), records });
});

// ---------- report cards ----------
router.get('/children/:id/reports', (req, res) => {
  const kid = ownChild(req, res); if (!kid) return;
  const terms = db.prepare(`SELECT DISTINCT sc.academic_session, sc.term, sc.class_id FROM scores sc
    JOIN report_status rs ON rs.class_id = sc.class_id AND rs.academic_session = sc.academic_session AND rs.term = sc.term AND rs.published = 1
    WHERE sc.student_id = ? ORDER BY sc.academic_session DESC`).all(kid.id)
    .map((t) => ({ session: t.academic_session, term: t.term }))
    .sort((a, b) => b.session.localeCompare(a.session) || S.TERMS.indexOf(b.term) - S.TERMS.indexOf(a.term));
  res.json({ child: kid, reports: terms, current: S.current() });
});

router.get('/children/:id/report', (req, res) => {
  const kid = ownChild(req, res); if (!kid) return;
  const sheet = S.reportSheet(kid.id, str(req.query.session, 20), str(req.query.term, 20));
  if (!sheet || !sheet.published || !sheet.subjects.length) return bad(res, 'This report card has not been published yet.', 404);
  res.json(sheet);
});

// ---------- notifications ----------
router.get('/notifications', (req, res) => {
  res.json(db.prepare('SELECT id, kind, title, body, link, created_at, read_at FROM notifications WHERE parent_id = ? ORDER BY id DESC LIMIT 50').all(req.parent.id));
});
router.post('/notifications/read', (req, res) => {
  db.prepare("UPDATE notifications SET read_at = datetime('now') WHERE parent_id = ? AND read_at IS NULL").run(req.parent.id);
  res.json({ ok: true });
});

// ---------- messages ----------
router.get('/threads', (req, res) => {
  res.json(db.prepare(`SELECT t.id, t.subject, t.parent_unread AS unread, t.last_at, s.other_names || ' ' || s.surname AS child,
    (SELECT body FROM messages m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1) AS last_body
    FROM threads t LEFT JOIN students s ON s.id = t.student_id WHERE t.parent_id = ? ORDER BY t.last_at DESC, t.id DESC`).all(req.parent.id));
});

router.get('/threads/:id', (req, res) => {
  const t = db.prepare('SELECT * FROM threads WHERE id = ? AND parent_id = ?').get(Number(req.params.id), req.parent.id);
  if (!t) return bad(res, 'Conversation not found.', 404);
  db.prepare('UPDATE threads SET parent_unread = 0 WHERE id = ?').run(t.id);
  const msgs = db.prepare(`SELECT m.id, m.sender_type, m.body, m.created_at, CASE WHEN m.sender_type = 'staff' THEN st.name ELSE 'You' END AS sender
    FROM messages m LEFT JOIN staff st ON m.sender_type = 'staff' AND st.id = m.sender_id WHERE m.thread_id = ? ORDER BY m.id`).all(t.id);
  const child = t.student_id ? db.prepare("SELECT other_names || ' ' || surname AS name FROM students WHERE id = ?").get(t.student_id) : null;
  res.json({ id: t.id, subject: t.subject, child: child?.name || null, messages: msgs });
});

router.post('/threads', rateLimit('parent-msg', 30, 60 * 60 * 1000), (req, res) => {
  const subject = str(req.body.subject, 120); const body = str(req.body.body);
  if (!subject || !body) return bad(res, 'Add a subject and your message.');
  let kid = null;
  if (req.body.student_id) {
    kid = myChildren(req.parent.id).find((k) => k.id === Number(req.body.student_id));
    if (!kid) return bad(res, 'Choose one of your children.');
  }
  const id = Number(db.prepare(`INSERT INTO threads (parent_id, student_id, class_id, subject, started_by, staff_unread) VALUES (?, ?, ?, ?, 'parent', 1)`)
    .run(req.parent.id, kid?.id || null, kid?.class_id || null, subject).lastInsertRowid);
  db.prepare("INSERT INTO messages (thread_id, sender_type, sender_id, body) VALUES (?, 'parent', ?, ?)").run(id, req.parent.id, body);
  res.status(201).json({ id });
});

router.post('/threads/:id/messages', rateLimit('parent-msg', 30, 60 * 60 * 1000), (req, res) => {
  const t = db.prepare('SELECT * FROM threads WHERE id = ? AND parent_id = ?').get(Number(req.params.id), req.parent.id);
  if (!t) return bad(res, 'Conversation not found.', 404);
  const body = str(req.body.body);
  if (!body) return bad(res, 'Type a message first.');
  db.prepare("INSERT INTO messages (thread_id, sender_type, sender_id, body) VALUES (?, 'parent', ?, ?)").run(t.id, req.parent.id, body);
  db.prepare("UPDATE threads SET staff_unread = staff_unread + 1, last_at = datetime('now') WHERE id = ?").run(t.id);
  res.status(201).json({ ok: true });
});

module.exports = router;
