// Admin panel: registrations, schools, payments, class links, enquiries and admin accounts.
const { db, verifyPassword, hashPassword, tx } = require('../db');
const { startSession, endSession, endAllSessions, requireAdmin, rateLimit } = require('../lib/auth');
const Router = require('../lib/async-router');
const { str, int, money, bad, isEmail, isDateTime, isLink, isUnique, lagosNow, tempPassword, PACKAGES } = require('../lib/util');

const router = Router();

// ---------- auth ----------
router.post('/login', rateLimit('admin-login', 10), async (req, res) => {
  const a = await db.prepare('SELECT * FROM admins WHERE username = ? AND active = 1').get(str(req.body.username, 60).toLowerCase());
  if (!a || !verifyPassword(req.body.password || '', a.password_hash)) return bad(res, 'Incorrect username or password.', 401);
  await startSession(req, res, 'admin', a.id);
  res.json({ ok: true, must_change: Boolean(a.must_change) });
});
router.post('/logout', async (req, res) => { await endSession(req, res, 'admin'); res.json({ ok: true }); });

router.use(requireAdmin);

router.get('/me', (req, res) => res.json({ ...req.admin, must_change: Boolean(req.admin.must_change), packages: PACKAGES }));

router.post('/change-password', async (req, res) => {
  const a = await db.prepare('SELECT * FROM admins WHERE id = ?').get(req.admin.id);
  if (!verifyPassword(req.body.current || '', a.password_hash)) return bad(res, 'Your current password is incorrect.');
  if (String(req.body.next || '').length < 10) return bad(res, 'Choose a password of at least 10 characters.');
  await db.prepare('UPDATE admins SET password_hash = ?, must_change = 0 WHERE id = ?').run(hashPassword(req.body.next), a.id);
  res.json({ ok: true });
});

// ---------- dashboard ----------
router.get('/dashboard', async (req, res) => {
  const n = async (sql, ...p) => (await db.prepare(sql).get(...p)).n;
  res.json({
    new_registrations: await n("SELECT COUNT(*) AS n FROM registrations WHERE status = 'new'"),
    schools: await n('SELECT COUNT(*) AS n FROM schools WHERE active = 1'),
    open_enquiries: await n('SELECT COUNT(*) AS n FROM enquiries WHERE handled = 0'),
    outstanding: await n('SELECT COALESCE(SUM(outstanding), 0) AS n FROM accounts a JOIN schools s ON s.id = a.school_id WHERE s.active = 1'),
    paid: await n('SELECT COALESCE(SUM(paid), 0) AS n FROM accounts a JOIN schools s ON s.id = a.school_id WHERE s.active = 1'),
    upcoming: await db.prepare(`SELECT c.id, c.title, c.starts_at, c.link, s.name AS school FROM classes c LEFT JOIN schools s ON s.id = c.school_id
      WHERE c.starts_at >= ? ORDER BY c.starts_at LIMIT 5`).all(lagosNow(-180)),
    recent: await db.prepare("SELECT id, school_name, contact_name, package, created_at FROM registrations WHERE status = 'new' ORDER BY id DESC LIMIT 5").all(),
  });
});

// ---------- registrations ----------
router.get('/registrations', async (req, res) => {
  const status = ['new', 'approved', 'declined'].includes(req.query.status) ? req.query.status : null;
  res.json(await db.prepare(`SELECT * FROM registrations ${status ? 'WHERE status = ?' : ''} ORDER BY id DESC`).all(...(status ? [status] : [])));
});

// Approve: creates the school's portal login from the registration.
router.post('/registrations/:id/approve', async (req, res) => {
  const r = await db.prepare('SELECT * FROM registrations WHERE id = ?').get(int(req.params.id));
  if (!r) return bad(res, 'Registration not found.', 404);
  if (r.status === 'approved') return bad(res, 'This registration already has a school account.');
  if (await db.prepare('SELECT 1 FROM schools WHERE email = ?').get(r.email)) return bad(res, `A school already uses the login ${r.email}. Change the email on that school first, or add this school by hand.`);
  const password = tempPassword();
  const id = await tx(async () => {
    const sid = Number((await db.prepare(`INSERT INTO schools (name, contact_name, address, city, state, phone, email, year_established, eps_number, package, teachers, password_hash)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(r.school_name, r.contact_name, r.address, r.city, r.state, r.phone, r.email, r.year_established, r.eps_number, r.package, r.teachers, hashPassword(password))).lastInsertRowid);
    await db.prepare("UPDATE registrations SET status = 'approved', school_id = ? WHERE id = ?").run(sid, r.id);
    return sid;
  });
  res.status(201).json({ id, name: r.school_name, email: r.email, password });
});

router.post('/registrations/:id/status', async (req, res) => {
  const status = req.body.status;
  if (!['new', 'declined'].includes(status)) return bad(res, 'Unknown status.');
  const r = await db.prepare("UPDATE registrations SET status = ? WHERE id = ? AND status != 'approved'").run(status, int(req.params.id));
  if (!r.changes) return bad(res, 'That registration can’t be changed.');
  res.json({ ok: true });
});

router.delete('/registrations/:id', async (req, res) => {
  await db.prepare("DELETE FROM registrations WHERE id = ? AND status != 'approved'").run(int(req.params.id));
  res.json({ ok: true });
});

// ---------- schools ----------
const SCHOOL_FIELDS = ['name', 'contact_name', 'address', 'city', 'state', 'phone', 'email', 'year_established', 'eps_number', 'package', 'teachers'];
function schoolBody(b) {
  const s = {};
  for (const f of SCHOOL_FIELDS) s[f] = f === 'teachers' ? int(b[f]) : str(b[f], f === 'address' ? 400 : 160) || null;
  if (s.email) s.email = s.email.toLowerCase();
  return s;
}

router.get('/schools', async (req, res) => {
  res.json(await db.prepare(`SELECT s.id, s.name, s.contact_name, s.phone, s.email, s.package, s.city, s.state, s.active, s.must_change,
      a.session_label, a.amount, a.paid, a.outstanding, a.balance
    FROM schools s LEFT JOIN LATERAL (SELECT * FROM accounts WHERE school_id = s.id ORDER BY id DESC LIMIT 1) a ON true
    ORDER BY s.active DESC, s.name`).all());
});

router.post('/schools', async (req, res) => {
  const s = schoolBody(req.body || {});
  if (!s.name) return bad(res, 'Enter the school’s name.');
  if (!isEmail(s.email)) return bad(res, 'Enter a valid email address: it is the school’s login.');
  const password = tempPassword();
  try {
    const id = Number((await db.prepare(`INSERT INTO schools (${SCHOOL_FIELDS.join(', ')}, password_hash) VALUES (${SCHOOL_FIELDS.map(() => '?').join(', ')}, ?)`)
      .run(...SCHOOL_FIELDS.map((f) => s[f]), hashPassword(password))).lastInsertRowid);
    res.status(201).json({ id, name: s.name, email: s.email, password });
  } catch (e) {
    if (isUnique(e)) return bad(res, 'Another school already uses that email address.');
    throw e;
  }
});

router.get('/schools/:id', async (req, res) => {
  const id = int(req.params.id);
  const school = await db.prepare(`SELECT ${SCHOOL_FIELDS.join(', ')}, id, active, must_change, created_at FROM schools WHERE id = ?`).get(id);
  if (!school) return bad(res, 'School not found.', 404);
  school.accounts = await db.prepare('SELECT * FROM accounts WHERE school_id = ? ORDER BY id DESC').all(id);
  school.classes = await db.prepare('SELECT * FROM classes WHERE school_id = ? ORDER BY starts_at DESC').all(id);
  res.json(school);
});

router.put('/schools/:id', async (req, res) => {
  const s = schoolBody(req.body || {});
  if (!s.name) return bad(res, 'Enter the school’s name.');
  if (!isEmail(s.email)) return bad(res, 'Enter a valid email address: it is the school’s login.');
  try {
    const r = await db.prepare(`UPDATE schools SET ${SCHOOL_FIELDS.map((f) => `${f} = ?`).join(', ')} WHERE id = ?`).run(...SCHOOL_FIELDS.map((f) => s[f]), int(req.params.id));
    if (!r.changes) return bad(res, 'School not found.', 404);
  } catch (e) {
    if (isUnique(e)) return bad(res, 'Another school already uses that email address.');
    throw e;
  }
  res.json({ ok: true });
});

router.post('/schools/:id/active', async (req, res) => {
  const id = int(req.params.id); const active = req.body.active ? 1 : 0;
  await db.prepare('UPDATE schools SET active = ? WHERE id = ?').run(active, id);
  if (!active) await endAllSessions('school', id);
  res.json({ ok: true });
});

router.post('/schools/:id/reset-password', async (req, res) => {
  const id = int(req.params.id);
  const s = await db.prepare('SELECT name, email FROM schools WHERE id = ?').get(id);
  if (!s) return bad(res, 'School not found.', 404);
  const password = tempPassword();
  await db.prepare('UPDATE schools SET password_hash = ?, must_change = 1 WHERE id = ?').run(hashPassword(password), id);
  await endAllSessions('school', id);
  res.json({ ...s, password });
});

router.delete('/schools/:id', async (req, res) => {
  const id = int(req.params.id);
  await tx(async () => {
    await db.prepare("UPDATE registrations SET school_id = NULL, status = 'declined' WHERE school_id = ?").run(id);
    await endAllSessions('school', id);
    await db.prepare('DELETE FROM schools WHERE id = ?').run(id);
  });
  res.json({ ok: true });
});

// ---------- payments (accounts) ----------
function accountBody(b) {
  return { session_label: str(b.session_label, 80), amount: money(b.amount), paid: money(b.paid), outstanding: money(b.outstanding), balance: money(b.balance), note: str(b.note, 500) || null };
}
const accountOk = (a) => (!a.session_label ? 'Enter the session or term, for example 2026/2027 Second Term.'
  : [a.amount, a.paid, a.outstanding, a.balance].some((v) => v < 0 || v > 1e11) ? 'Amounts must be between ₦0 and ₦100 billion.' : null);

router.post('/schools/:id/accounts', async (req, res) => {
  const a = accountBody(req.body || {}); const err = accountOk(a); if (err) return bad(res, err);
  const sid = int(req.params.id);
  if (!(await db.prepare('SELECT 1 FROM schools WHERE id = ?').get(sid))) return bad(res, 'School not found.', 404);
  try {
    const { lastInsertRowid } = await db.prepare('INSERT INTO accounts (school_id, session_label, amount, paid, outstanding, balance, note) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(sid, a.session_label, a.amount, a.paid, a.outstanding, a.balance, a.note);
    res.status(201).json({ id: lastInsertRowid });
  } catch (e) {
    if (isUnique(e)) return bad(res, 'This school already has a record for that session. Edit it instead.');
    throw e;
  }
});

router.put('/accounts/:id', async (req, res) => {
  const a = accountBody(req.body || {}); const err = accountOk(a); if (err) return bad(res, err);
  try {
    const r = await db.prepare("UPDATE accounts SET session_label = ?, amount = ?, paid = ?, outstanding = ?, balance = ?, note = ?, updated_at = datetime('now') WHERE id = ?")
      .run(a.session_label, a.amount, a.paid, a.outstanding, a.balance, a.note, int(req.params.id));
    if (!r.changes) return bad(res, 'Record not found.', 404);
  } catch (e) {
    if (isUnique(e)) return bad(res, 'This school already has a record for that session.');
    throw e;
  }
  res.json({ ok: true });
});

router.delete('/accounts/:id', async (req, res) => {
  await db.prepare('DELETE FROM accounts WHERE id = ?').run(int(req.params.id));
  res.json({ ok: true });
});

// ---------- classes ----------
function classBody(b) {
  return { school_id: b.school_id === 'all' || b.school_id === '' || b.school_id == null ? null : int(b.school_id),
    title: str(b.title, 160), starts_at: str(b.starts_at, 16), link: str(b.link, 500) || null, note: str(b.note, 500) || null };
}
const classOk = (c) => (!c.title ? 'Enter the class title.' : !isDateTime(c.starts_at) ? 'Enter the date and time of the class.'
  : !isLink(c.link) ? 'The class link must start with https://' : null);

router.get('/classes', async (req, res) => {
  const past = req.query.past === '1';
  res.json(await db.prepare(`SELECT c.*, s.name AS school FROM classes c LEFT JOIN schools s ON s.id = c.school_id
    WHERE c.starts_at ${past ? '<' : '>='} ? ORDER BY c.starts_at ${past ? 'DESC LIMIT 100' : ''}`).all(lagosNow(-180)));
});

router.post('/classes', async (req, res) => {
  const c = classBody(req.body || {}); const err = classOk(c); if (err) return bad(res, err);
  if (c.school_id && !(await db.prepare('SELECT 1 FROM schools WHERE id = ?').get(c.school_id))) return bad(res, 'School not found.');
  const { lastInsertRowid } = await db.prepare('INSERT INTO classes (school_id, title, starts_at, link, note) VALUES (?, ?, ?, ?, ?)').run(c.school_id, c.title, c.starts_at, c.link, c.note);
  res.status(201).json({ id: lastInsertRowid });
});

router.put('/classes/:id', async (req, res) => {
  const c = classBody(req.body || {}); const err = classOk(c); if (err) return bad(res, err);
  const r = await db.prepare('UPDATE classes SET school_id = ?, title = ?, starts_at = ?, link = ?, note = ? WHERE id = ?').run(c.school_id, c.title, c.starts_at, c.link, c.note, int(req.params.id));
  if (!r.changes) return bad(res, 'Class not found.', 404);
  res.json({ ok: true });
});

router.delete('/classes/:id', async (req, res) => {
  await db.prepare('DELETE FROM classes WHERE id = ?').run(int(req.params.id));
  res.json({ ok: true });
});

// ---------- enquiries ----------
router.get('/enquiries', async (req, res) => res.json(await db.prepare('SELECT * FROM enquiries ORDER BY handled, id DESC LIMIT 300').all()));
router.post('/enquiries/:id/handled', async (req, res) => {
  await db.prepare('UPDATE enquiries SET handled = ? WHERE id = ?').run(req.body.handled ? 1 : 0, int(req.params.id));
  res.json({ ok: true });
});
router.delete('/enquiries/:id', async (req, res) => { await db.prepare('DELETE FROM enquiries WHERE id = ?').run(int(req.params.id)); res.json({ ok: true }); });

// ---------- admin accounts ----------
router.get('/admins', async (req, res) => res.json(await db.prepare('SELECT id, name, username, active, must_change, created_at FROM admins ORDER BY name').all()));

router.post('/admins', async (req, res) => {
  const name = str(req.body.name, 120); const username = str(req.body.username, 40).toLowerCase();
  if (!name || !/^[a-z0-9._-]{3,40}$/.test(username)) return bad(res, 'Enter a name and a username of 3–40 letters, numbers, dots or dashes.');
  const password = tempPassword();
  try {
    await db.prepare('INSERT INTO admins (name, username, password_hash) VALUES (?, ?, ?)').run(name, username, hashPassword(password));
  } catch (e) {
    if (isUnique(e)) return bad(res, 'That username is taken.');
    throw e;
  }
  res.status(201).json({ name, username, password });
});

router.post('/admins/:id/reset-password', async (req, res) => {
  const id = int(req.params.id);
  const a = await db.prepare('SELECT name, username FROM admins WHERE id = ?').get(id);
  if (!a) return bad(res, 'Admin not found.', 404);
  const password = tempPassword();
  await db.prepare('UPDATE admins SET password_hash = ?, must_change = 1 WHERE id = ?').run(hashPassword(password), id);
  await endAllSessions('admin', id);
  res.json({ ...a, password });
});

router.post('/admins/:id/active', async (req, res) => {
  const id = int(req.params.id);
  if (id === req.admin.id) return bad(res, 'You can’t switch off your own account.');
  const active = req.body.active ? 1 : 0;
  await db.prepare('UPDATE admins SET active = ? WHERE id = ?').run(active, id);
  if (!active) await endAllSessions('admin', id);
  res.json({ ok: true });
});

module.exports = router;
