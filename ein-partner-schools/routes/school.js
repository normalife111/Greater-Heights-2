// School portal: each partner school sees its own payments and class links.
const { db, verifyPassword, hashPassword } = require('../db');
const { startSession, endSession, requireSchool, rateLimit } = require('../lib/auth');
const Router = require('../lib/async-router');
const { str, bad, lagosNow } = require('../lib/util');

const router = Router();

router.post('/login', rateLimit('school-login', 10), async (req, res) => {
  const s = await db.prepare('SELECT * FROM schools WHERE email = ? AND active = 1').get(str(req.body.email, 160).toLowerCase());
  if (!s || !verifyPassword(req.body.password || '', s.password_hash)) return bad(res, 'Incorrect email or password.', 401);
  await startSession(req, res, 'school', s.id);
  res.json({ ok: true, must_change: Boolean(s.must_change) });
});
router.post('/logout', async (req, res) => { await endSession(req, res, 'school'); res.json({ ok: true }); });

router.use(requireSchool);

router.get('/me', async (req, res) => {
  const accounts = await db.prepare('SELECT session_label, amount, paid, outstanding, balance, note, updated_at FROM accounts WHERE school_id = ? ORDER BY id DESC').all(req.school.id);
  // A class stays listed until 3 hours after it starts, so a school joining late still sees the link.
  const classes = await db.prepare(`SELECT id, title, starts_at, link, note FROM classes
    WHERE (school_id = ? OR school_id IS NULL) AND starts_at >= ? ORDER BY starts_at LIMIT 10`).all(req.school.id, lagosNow(-180));
  res.json({ ...req.school, must_change: Boolean(req.school.must_change), accounts, classes, now: lagosNow() });
});

router.post('/change-password', async (req, res) => {
  const s = await db.prepare('SELECT * FROM schools WHERE id = ?').get(req.school.id);
  if (!verifyPassword(req.body.current || '', s.password_hash)) return bad(res, 'Your current password is incorrect.');
  if (String(req.body.next || '').length < 8) return bad(res, 'Choose a password of at least 8 characters.');
  await db.prepare('UPDATE schools SET password_hash = ?, must_change = 0 WHERE id = ?').run(hashPassword(req.body.next), s.id);
  res.json({ ok: true });
});

module.exports = router;
