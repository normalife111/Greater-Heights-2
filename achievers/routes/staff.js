const multer = require('multer');
const { db, verifyPassword, hashPassword, getSetting, setSetting, tx } = require('../db');
const { startSession, endSession, endAllSessions, requireStaff, rateLimit } = require('../lib/auth');
const Router = require('../lib/async-router');
const S = require('../lib/school');
const { notify, parentsOf, whatsappEnabled } = require('../lib/notify');

const router = Router();
const str = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const int = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Math.round(Number(v)));
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const deny = (res) => bad(res, "You don't have permission to do that.", 403);
const validSession = (s) => /^\d{4}\/\d{4}$/.test(s || '');
const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !Number.isNaN(Date.parse(d));
const need = (...roles) => (req, res, next) => (S.has(req.staff, ...roles) ? next() : deny(res));
const messagesSeeAll = (s) => S.has(s, 'principal', 'front_desk');
const isUnique = (e) => e && (e.code === '23505' || /unique|duplicate key/i.test(String(e.message)));

// ---------- auth ----------
router.post('/login', rateLimit('staff-login', 10), async (req, res) => {
  const s = await db.prepare('SELECT * FROM staff WHERE username = ? AND active = 1').get(str(req.body.username, 60).toLowerCase());
  if (!s || !verifyPassword(req.body.password || '', s.password_hash)) return bad(res, 'Incorrect username or password.', 401);
  await startSession(req, res, 'staff', s.id);
  res.json({ ok: true, must_change: Boolean(s.must_change) });
});
router.post('/logout', async (req, res) => { await endSession(req, res, 'staff'); res.json({ ok: true }); });

router.use(requireStaff);

router.get('/me', async (req, res) => {
  const ids = await S.classesFor(req.staff);
  const ct = await S.classTeacherOf(req.staff);
  const classes = (await db.prepare('SELECT id, name, level FROM classes ORDER BY sort, name').all())
    .filter((c) => ids.includes(c.id)).map((c) => ({ ...c, is_class_teacher: ct.includes(c.id) }));
  res.json({
    ...req.staff, classes, role_names: S.ROLES, terms: S.TERMS, levels: S.LEVELS, max: S.MAX, ratings: S.RATINGS,
    current: await S.current(), whatsapp: whatsappEnabled(), school_name: await getSetting('school_name'),
  });
});

router.post('/change-password', async (req, res) => {
  const s = await db.prepare('SELECT * FROM staff WHERE id = ?').get(req.staff.id);
  if (!verifyPassword(req.body.current || '', s.password_hash)) return bad(res, 'Your current password is incorrect.');
  if (String(req.body.next || '').length < 8) return bad(res, 'Choose a password of at least 8 characters.');
  await db.prepare('UPDATE staff SET password_hash = ?, must_change = 0 WHERE id = ?').run(hashPassword(req.body.next), s.id);
  res.json({ ok: true });
});

// ---------- dashboard ----------
router.get('/dashboard', async (req, res) => {
  const { session, term } = await S.current();
  const today = new Date().toISOString().slice(0, 10);
  const ids = await S.classesFor(req.staff);
  const classes = (await db.prepare(`SELECT c.id, c.name, c.level, st.name AS class_teacher,
      (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id AND s.active = 1) AS students,
      (SELECT COUNT(*) FROM attendance a WHERE a.class_id = c.id AND a.date = ?) AS marked,
      (SELECT COUNT(*) FROM attendance a WHERE a.class_id = c.id AND a.date = ? AND a.status != 'present') AS not_present,
      (SELECT published FROM report_status r WHERE r.class_id = c.id AND r.academic_session = ? AND r.term = ?) AS published
    FROM classes c LEFT JOIN staff st ON st.id = c.class_teacher_id ORDER BY c.sort, c.name`).all(today, today, session, term))
    .filter((c) => ids.includes(c.id));
  res.json({
    session, term, today, classes,
    totals: {
      students: (await db.prepare('SELECT COUNT(*) AS n FROM students WHERE active = 1').get()).n,
      parents: (await db.prepare('SELECT COUNT(*) AS n FROM parents').get()).n,
      staff: (await db.prepare('SELECT COUNT(*) AS n FROM staff WHERE active = 1').get()).n,
      unread_messages: (await visibleThreads(req.staff)).reduce((a, t) => a + (t.staff_unread ? 1 : 0), 0),
    },
    whatsapp: whatsappEnabled(),
  });
});

// ---------- classes & subjects ----------
router.get('/classes', async (req, res) => {
  const ids = await S.classesFor(req.staff);
  res.json((await db.prepare(`SELECT c.*, st.name AS class_teacher, (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id AND s.active = 1) AS students
    FROM classes c LEFT JOIN staff st ON st.id = c.class_teacher_id ORDER BY c.sort, c.name`).all()).map((c) => ({ ...c, mine: ids.includes(c.id) })));
});

router.post('/classes', need('admin'), async (req, res) => {
  const name = str(req.body.name, 40); const level = req.body.level;
  if (!name || !S.LEVELS[level]) return bad(res, 'Give the class a name and level.');
  if (await db.prepare('SELECT 1 FROM classes WHERE name = ?').get(name)) return bad(res, 'A class with that name already exists.');
  const id = await tx(async () => {
    const cid = Number((await db.prepare('INSERT INTO classes (name, level, sort) VALUES (?, ?, (SELECT COALESCE(MAX(sort), 0) + 1 FROM classes))').run(name, level)).lastInsertRowid);
    await db.prepare('INSERT INTO class_subjects (class_id, subject_id) SELECT ?, id FROM subjects WHERE level = ?').run(cid, level);
    return cid;
  });
  res.status(201).json({ id });
});

router.patch('/classes/:id', need('admin'), async (req, res) => {
  const c = await db.prepare('SELECT * FROM classes WHERE id = ?').get(int(req.params.id));
  if (!c) return bad(res, 'Class not found.', 404);
  const teacher = req.body.class_teacher_id === undefined ? c.class_teacher_id : int(req.body.class_teacher_id);
  if (teacher && !(await db.prepare('SELECT 1 FROM staff WHERE id = ? AND active = 1').get(teacher))) return bad(res, 'Choose a staff member.');
  try {
    await db.prepare('UPDATE classes SET name = ?, class_teacher_id = ? WHERE id = ?').run(str(req.body.name, 40) || c.name, teacher, c.id);
  } catch (e) { if (isUnique(e)) return bad(res, 'A class with that name already exists.'); throw e; }
  if (teacher) await addRole(teacher, 'class_teacher');
  res.json({ ok: true });
});

router.delete('/classes/:id', need('admin'), async (req, res) => {
  const id = int(req.params.id);
  if (await db.prepare('SELECT 1 FROM students WHERE class_id = ? AND active = 1').get(id)) return bad(res, 'Move the pupils in this class first.');
  await db.prepare('DELETE FROM classes WHERE id = ?').run(id);
  res.json({ ok: true });
});

router.get('/subjects', async (req, res) => {
  res.json(await db.prepare('SELECT * FROM subjects ORDER BY level, sort, name').all());
});

router.post('/subjects', need('admin'), async (req, res) => {
  const name = str(req.body.name, 60); const level = req.body.level;
  if (!name || !S.LEVELS[level]) return bad(res, 'Give the subject a name and level.');
  if (await db.prepare('SELECT 1 FROM subjects WHERE name = ? AND level = ?').get(name, level)) return bad(res, 'That subject already exists for this level.');
  const id = await tx(async () => {
    const sid = Number((await db.prepare('INSERT INTO subjects (name, level, sort) VALUES (?, ?, (SELECT COALESCE(MAX(sort), 0) + 1 FROM subjects))').run(name, level)).lastInsertRowid);
    await db.prepare('INSERT INTO class_subjects (class_id, subject_id) SELECT id, ? FROM classes WHERE level = ?').run(sid, level);
    return sid;
  });
  res.status(201).json({ id });
});

router.delete('/subjects/:id', need('admin'), async (req, res) => {
  const id = int(req.params.id);
  if (await db.prepare('SELECT 1 FROM scores WHERE subject_id = ? AND (ca1 IS NOT NULL OR ca2 IS NOT NULL OR exam IS NOT NULL)').get(id)) {
    return bad(res, 'This subject already has scores, so it can\'t be deleted. Remove it from classes instead.');
  }
  await db.prepare('DELETE FROM subjects WHERE id = ?').run(id);
  res.json({ ok: true });
});

router.get('/classes/:id/subjects', async (req, res) => {
  const c = await db.prepare('SELECT * FROM classes WHERE id = ?').get(int(req.params.id));
  if (!c) return bad(res, 'Class not found.', 404);
  res.json(await db.prepare(`SELECT su.id AS subject_id, su.name, cs.teacher_id, st.name AS teacher, cs.class_id IS NOT NULL AS offered
    FROM subjects su LEFT JOIN class_subjects cs ON cs.subject_id = su.id AND cs.class_id = ? LEFT JOIN staff st ON st.id = cs.teacher_id
    WHERE su.level = ? ORDER BY su.sort, su.name`).all(c.id, c.level));
});

router.put('/classes/:id/subjects', need('admin'), async (req, res) => {
  const c = await db.prepare('SELECT * FROM classes WHERE id = ?').get(int(req.params.id));
  if (!c) return bad(res, 'Class not found.', 404);
  const items = Array.isArray(req.body.items) ? req.body.items : [];
  await tx(async () => {
    for (const it of items) {
      const sid = int(it.subject_id);
      const sub = await db.prepare('SELECT * FROM subjects WHERE id = ? AND level = ?').get(sid, c.level);
      if (!sub) continue;
      if (!it.offered) { await db.prepare('DELETE FROM class_subjects WHERE class_id = ? AND subject_id = ?').run(c.id, sid); continue; }
      const teacher = int(it.teacher_id);
      await db.prepare(`INSERT INTO class_subjects (class_id, subject_id, teacher_id) VALUES (?, ?, ?)
        ON CONFLICT(class_id, subject_id) DO UPDATE SET teacher_id = excluded.teacher_id`).run(c.id, sid, teacher);
      if (teacher) await addRole(teacher, 'subject_teacher');
    }
  });
  res.json({ ok: true });
});

async function addRole(staffId, role) {
  const s = await db.prepare('SELECT roles FROM staff WHERE id = ?').get(staffId);
  if (!s) return;
  const roles = s.roles ? s.roles.split(',') : [];
  if (!roles.includes(role)) await db.prepare('UPDATE staff SET roles = ? WHERE id = ?').run([...roles, role].join(','), staffId);
}

// ---------- staff accounts ----------
router.get('/staff', async (req, res) => {
  const rows = await db.prepare('SELECT id, name, username, phone, email, roles, active, created_at FROM staff ORDER BY active DESC, name').all();
  if (!S.isAdmin(req.staff)) return res.json(rows.filter((r) => r.active).map(({ id, name }) => ({ id, name })));
  res.json(rows.map((r) => ({ ...r, roles: r.roles ? r.roles.split(',') : [], phone: S.localPhone(r.phone) })));
});

function cleanRoles(list) {
  return [...new Set((Array.isArray(list) ? list : []).filter((r) => S.ROLES[r]))];
}

router.post('/staff', need('admin'), async (req, res) => {
  const name = str(req.body.name, 100); const username = str(req.body.username, 40).toLowerCase();
  if (!name) return bad(res, 'Enter the staff member\'s name.');
  if (!/^[a-z0-9._-]{3,40}$/.test(username)) return bad(res, 'Username: at least 3 letters or numbers (dots, dashes and underscores allowed).');
  const roles = cleanRoles(req.body.roles);
  if (!roles.length) return bad(res, 'Choose at least one role.');
  const phone = req.body.phone ? S.normalizePhone(req.body.phone) : null;
  if (req.body.phone && !phone) return bad(res, 'Enter a valid Nigerian phone number.');
  if (await db.prepare('SELECT 1 FROM staff WHERE username = ?').get(username)) return bad(res, 'That username is already taken.');
  const password = S.tempPassword();
  await db.prepare('INSERT INTO staff (name, username, phone, email, roles, password_hash) VALUES (?, ?, ?, ?, ?, ?)')
    .run(name, username, phone, str(req.body.email, 120) || null, roles.join(','), hashPassword(password));
  res.status(201).json({ username, password });
});

router.patch('/staff/:id', need('admin'), async (req, res) => {
  const s = await db.prepare('SELECT * FROM staff WHERE id = ?').get(int(req.params.id));
  if (!s) return bad(res, 'Staff member not found.', 404);
  const roles = req.body.roles === undefined ? (s.roles ? s.roles.split(',') : []) : cleanRoles(req.body.roles);
  if (s.id === req.staff.id && !roles.includes('admin')) return bad(res, "You can't remove your own administrator role.");
  if (s.id === req.staff.id && req.body.active === false) return bad(res, "You can't deactivate your own account.");
  const phone = req.body.phone === undefined ? s.phone : (req.body.phone ? S.normalizePhone(req.body.phone) : null);
  if (req.body.phone && !phone) return bad(res, 'Enter a valid Nigerian phone number.');
  const active = req.body.active === undefined ? s.active : (req.body.active ? 1 : 0);
  await db.prepare('UPDATE staff SET name = ?, phone = ?, email = ?, roles = ?, active = ? WHERE id = ?')
    .run(str(req.body.name, 100) || s.name, phone, req.body.email === undefined ? s.email : (str(req.body.email, 120) || null), roles.join(','), active, s.id);
  if (!active) {
    await endAllSessions('staff', s.id);
    await db.prepare('UPDATE classes SET class_teacher_id = NULL WHERE class_teacher_id = ?').run(s.id);
    await db.prepare('UPDATE class_subjects SET teacher_id = NULL WHERE teacher_id = ?').run(s.id);
  }
  res.json({ ok: true });
});

router.post('/staff/:id/reset-password', need('admin'), async (req, res) => {
  const s = await db.prepare('SELECT * FROM staff WHERE id = ?').get(int(req.params.id));
  if (!s) return bad(res, 'Staff member not found.', 404);
  const password = S.tempPassword();
  await db.prepare('UPDATE staff SET password_hash = ?, must_change = 1 WHERE id = ?').run(hashPassword(password), s.id);
  await endAllSessions('staff', s.id);
  res.json({ username: s.username, password });
});

// ---------- pupils & parents ----------
async function canSeeStudent(staff, st) {
  return S.has(staff, 'front_desk', 'principal', 'exams_officer') || (await S.classesFor(staff)).includes(st.class_id);
}

router.get('/students', async (req, res) => {
  const ids = await S.classesFor(req.staff);
  let sql = `SELECT s.*, c.name AS class_name,
      (SELECT GROUP_CONCAT(p.name || ' (' || p.phone || ')', '; ') FROM parents p JOIN student_parents sp ON sp.parent_id = p.id WHERE sp.student_id = s.id) AS parents
    FROM students s LEFT JOIN classes c ON c.id = s.class_id WHERE 1 = 1`;
  const args = [];
  if (req.query.include_left !== '1') sql += ' AND s.active = 1';
  if (req.query.class_id) { sql += ' AND s.class_id = ?'; args.push(int(req.query.class_id)); }
  if (req.query.q) { const q = `%${str(req.query.q, 60)}%`; sql += ' AND (s.surname LIKE ? OR s.other_names LIKE ? OR s.admission_no LIKE ?)'; args.push(q, q, q); }
  const rows = (await db.prepare(sql + ' ORDER BY c.sort, s.surname, s.other_names').all(...args))
    .filter((s) => S.has(req.staff, 'front_desk', 'principal', 'exams_officer') || ids.includes(s.class_id))
    .map((s) => ({ ...s, parents: (s.parents || '').replace(/\((234)(\d+)\)/g, (m, a, b) => `(0${b})`) }));
  res.json(rows);
});

router.get('/students/:id', async (req, res) => {
  const st = await db.prepare('SELECT s.*, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id = s.class_id WHERE s.id = ?').get(int(req.params.id));
  if (!st || !(await canSeeStudent(req.staff, st))) return bad(res, 'Pupil not found.', 404);
  const parents = (await db.prepare('SELECT p.id, p.name, p.phone, p.email FROM parents p JOIN student_parents sp ON sp.parent_id = p.id WHERE sp.student_id = ?')
    .all(st.id)).map((p) => ({ ...p, phone: S.localPhone(p.phone) }));
  res.json({ ...st, parents });
});

// Find or create a parent by phone; returns { id, created, password? }
async function upsertParent({ name, phone, email }) {
  const p = S.normalizePhone(phone);
  if (!p) throw new Error(`"${phone}" is not a valid Nigerian phone number.`);
  const existing = await db.prepare('SELECT * FROM parents WHERE phone = ?').get(p);
  if (existing) {
    if (email && !existing.email) await db.prepare('UPDATE parents SET email = ? WHERE id = ?').run(email, existing.id);
    return { id: existing.id, created: false, name: existing.name, phone: S.localPhone(p) };
  }
  if (!str(name)) throw new Error(`Enter the parent's name for ${S.localPhone(p)}.`);
  const password = S.tempPassword();
  const id = Number((await db.prepare('INSERT INTO parents (name, phone, email, password_hash) VALUES (?, ?, ?, ?)')
    .run(str(name, 100), p, str(email, 120) || null, hashPassword(password))).lastInsertRowid);
  return { id, created: true, name: str(name, 100), phone: S.localPhone(p), password };
}

async function validateStudent(b, { partial = false } = {}) {
  const out = {};
  for (const k of ['admission_no', 'surname', 'other_names']) {
    if (b[k] !== undefined || !partial) { out[k] = str(b[k], 80); if (!out[k]) throw new Error('Admission number, surname and other names are required.'); }
  }
  if (out.admission_no) out.admission_no = out.admission_no.toUpperCase();
  if (b.gender !== undefined || !partial) {
    const g = String(b.gender || '').toLowerCase();
    out.gender = g.startsWith('m') ? 'Male' : g.startsWith('f') ? 'Female' : null;
    if (!out.gender) throw new Error('Choose Male or Female.');
  }
  if (b.dob !== undefined && b.dob !== '') {
    if (!isDate(b.dob)) throw new Error('Enter the date of birth as YYYY-MM-DD.');
    out.dob = b.dob;
  }
  if (b.class_id !== undefined || !partial) {
    out.class_id = int(b.class_id);
    if (!(await db.prepare('SELECT 1 FROM classes WHERE id = ?').get(out.class_id))) throw new Error('Choose a class.');
  }
  return out;
}

class UserError extends Error {}

router.post('/students', need('front_desk'), async (req, res) => {
  try {
    const logins = [];
    const id = await tx(async () => {
      let v;
      try { v = await validateStudent(req.body); } catch (e) { throw new UserError(e.message); }
      if (await db.prepare('SELECT 1 FROM students WHERE admission_no = ?').get(v.admission_no)) throw new UserError('That admission number is already used.');
      const sid = Number((await db.prepare('INSERT INTO students (admission_no, surname, other_names, gender, dob, class_id) VALUES (?, ?, ?, ?, ?, ?)')
        .run(v.admission_no, v.surname, v.other_names, v.gender, v.dob || null, v.class_id)).lastInsertRowid);
      for (const p of (req.body.parents || []).filter((x) => x && x.phone)) {
        let r;
        try { r = await upsertParent(p); } catch (e) { throw new UserError(e.message); }
        await db.prepare('INSERT OR IGNORE INTO student_parents (student_id, parent_id) VALUES (?, ?)').run(sid, r.id);
        logins.push(r);
      }
      return sid;
    });
    res.status(201).json({ id, parents: logins });
  } catch (e) { if (e instanceof UserError) return bad(res, e.message); throw e; }
});

router.patch('/students/:id', need('front_desk'), async (req, res) => {
  const st = await db.prepare('SELECT * FROM students WHERE id = ?').get(int(req.params.id));
  if (!st) return bad(res, 'Pupil not found.', 404);
  let v;
  try { v = { ...st, ...(await validateStudent(req.body, { partial: true })) }; } catch (e) { return bad(res, e.message); }
  if (req.body.active !== undefined) v.active = req.body.active ? 1 : 0;
  if (v.admission_no !== st.admission_no && await db.prepare('SELECT 1 FROM students WHERE admission_no = ? AND id != ?').get(v.admission_no, st.id)) {
    return bad(res, 'That admission number is already used.');
  }
  await db.prepare('UPDATE students SET admission_no = ?, surname = ?, other_names = ?, gender = ?, dob = ?, class_id = ?, active = ? WHERE id = ?')
    .run(v.admission_no, v.surname, v.other_names, v.gender, v.dob || null, v.class_id, v.active, st.id);
  res.json({ ok: true });
});

router.post('/students/:id/parents', need('front_desk'), async (req, res) => {
  const st = await db.prepare('SELECT * FROM students WHERE id = ?').get(int(req.params.id));
  if (!st) return bad(res, 'Pupil not found.', 404);
  let r;
  try { r = await upsertParent(req.body); } catch (e) { return bad(res, e.message); }
  await db.prepare('INSERT OR IGNORE INTO student_parents (student_id, parent_id) VALUES (?, ?)').run(st.id, r.id);
  res.status(201).json(r);
});

router.delete('/students/:id/parents/:pid', need('front_desk'), async (req, res) => {
  await db.prepare('DELETE FROM student_parents WHERE student_id = ? AND parent_id = ?').run(int(req.params.id), int(req.params.pid));
  res.json({ ok: true });
});

// CSV import: one row per pupil
function parseCsv(text) {
  const rows = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = ''; if (row.some((c) => c.trim())) rows.push(row); row = [];
    } else cell += ch;
  }
  row.push(cell); if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

router.post('/students/import', need('front_desk'), async (req, res) => {
  const rows = parseCsv(String(req.body.csv || ''));
  if (rows.length < 2) return bad(res, 'The file needs a header row and at least one pupil.');
  const head = rows[0].map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''));
  const col = (r, ...names) => { for (const n of names) { const i = head.indexOf(n); if (i >= 0) return (r[i] || '').trim(); } return ''; };
  const classes = Object.fromEntries((await db.prepare('SELECT id, name FROM classes').all()).map((c) => [c.name.toLowerCase().replace(/\s+/g, ' '), c.id]));
  const errors = []; const logins = []; let added = 0; let updated = 0;
  try {
    await tx(async () => {
      for (const [i, r] of rows.slice(1).entries()) {
        const line = i + 2;
        try {
          const clsName = col(r, 'class', 'class_name', 'class_and_arm').toLowerCase().replace(/\s+/g, ' ');
          const dobRaw = col(r, 'date_of_birth', 'dob');
          let dob = '';
          if (dobRaw) {
            const m = dobRaw.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
            dob = m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : dobRaw;
          }
          const v = await validateStudent({
            admission_no: col(r, 'admission_number', 'admission_no', 'admission'), surname: col(r, 'surname', 'last_name'),
            other_names: col(r, 'other_names', 'first_and_middle_names', 'first_name', 'first_names'), gender: col(r, 'gender', 'sex'),
            dob, class_id: classes[clsName] ?? null,
          });
          const existing = await db.prepare('SELECT id FROM students WHERE admission_no = ?').get(v.admission_no);
          let sid;
          if (existing) {
            await db.prepare('UPDATE students SET surname = ?, other_names = ?, gender = ?, dob = ?, class_id = ?, active = 1 WHERE id = ?')
              .run(v.surname, v.other_names, v.gender, v.dob || null, v.class_id, existing.id);
            sid = existing.id; updated++;
          } else {
            sid = Number((await db.prepare('INSERT INTO students (admission_no, surname, other_names, gender, dob, class_id) VALUES (?, ?, ?, ?, ?, ?)')
              .run(v.admission_no, v.surname, v.other_names, v.gender, v.dob || null, v.class_id)).lastInsertRowid);
            added++;
          }
          for (const [n, p, e] of [['parent_name', 'parent_phone', 'parent_email'], ['parent2_name', 'parent2_phone', 'parent2_email']]) {
            const phone = col(r, p, p.replace('phone', 'phone_number'));
            if (!phone) continue;
            const pr = await upsertParent({ name: col(r, n), phone, email: col(r, e) });
            await db.prepare('INSERT OR IGNORE INTO student_parents (student_id, parent_id) VALUES (?, ?)').run(sid, pr.id);
            if (pr.created) logins.push(pr);
          }
        } catch (e) {
          if (e.code) throw e; // a database error: stop and roll back
          errors.push(`Row ${line}: ${e.message}`);
        }
      }
      if (errors.length) throw new Error('rollback');
    });
  } catch (e) {
    if (e.message !== 'rollback') throw e;
    return res.status(400).json({ error: 'Nothing was imported. Fix these rows and try again.', errors: errors.slice(0, 50) });
  }
  res.json({ added, updated, parents: logins });
});

router.post('/students/promote', need('admin'), async (req, res) => {
  const from = await db.prepare('SELECT * FROM classes WHERE id = ?').get(int(req.body.from_class_id));
  if (!from) return bad(res, 'Choose the class to move pupils from.');
  if (req.body.to_class_id === 'left') {
    const n = (await db.prepare('UPDATE students SET active = 0 WHERE class_id = ? AND active = 1').run(from.id)).changes;
    return res.json({ moved: n, left: true });
  }
  const to = await db.prepare('SELECT * FROM classes WHERE id = ?').get(int(req.body.to_class_id));
  if (!to || to.id === from.id) return bad(res, 'Choose a different class to move them to.');
  const n = (await db.prepare('UPDATE students SET class_id = ? WHERE class_id = ? AND active = 1').run(to.id, from.id)).changes;
  res.json({ moved: n });
});

router.get('/parents', need('front_desk'), async (req, res) => {
  let sql = `SELECT p.id, p.name, p.phone, p.email, p.must_change, p.created_at,
    (SELECT GROUP_CONCAT(s.other_names || ' ' || s.surname, ', ') FROM students s JOIN student_parents sp ON sp.student_id = s.id WHERE sp.parent_id = p.id AND s.active = 1) AS children
    FROM parents p WHERE 1 = 1`;
  const args = [];
  if (req.query.q) {
    const q = `%${str(req.query.q, 60)}%`; const ph = S.normalizePhone(req.query.q);
    sql += ' AND (p.name LIKE ? OR p.phone LIKE ? OR p.email LIKE ?)'; args.push(q, ph ? `%${ph}%` : q, q);
  }
  res.json((await db.prepare(sql + ' ORDER BY p.name LIMIT 500').all(...args)).map((p) => ({ ...p, phone: S.localPhone(p.phone) })));
});

router.patch('/parents/:id', need('front_desk'), async (req, res) => {
  const p = await db.prepare('SELECT * FROM parents WHERE id = ?').get(int(req.params.id));
  if (!p) return bad(res, 'Parent not found.', 404);
  const phone = req.body.phone ? S.normalizePhone(req.body.phone) : p.phone;
  if (!phone) return bad(res, 'Enter a valid Nigerian phone number.');
  if (phone !== p.phone && await db.prepare('SELECT 1 FROM parents WHERE phone = ? AND id != ?').get(phone, p.id)) return bad(res, 'Another parent already uses that phone number.');
  await db.prepare('UPDATE parents SET name = ?, phone = ?, email = ? WHERE id = ?')
    .run(str(req.body.name, 100) || p.name, phone, req.body.email === undefined ? p.email : (str(req.body.email, 120) || null), p.id);
  res.json({ ok: true });
});

router.post('/parents/:id/reset-password', need('front_desk'), async (req, res) => {
  const p = await db.prepare('SELECT * FROM parents WHERE id = ?').get(int(req.params.id));
  if (!p) return bad(res, 'Parent not found.', 404);
  const password = S.tempPassword();
  await db.prepare('UPDATE parents SET password_hash = ?, must_change = 1 WHERE id = ?').run(hashPassword(password), p.id);
  await endAllSessions('parent', p.id);
  res.json({ name: p.name, phone: S.localPhone(p.phone), password });
});

// ---------- attendance ----------
router.get('/attendance', async (req, res) => {
  const classId = int(req.query.class_id); const date = req.query.date;
  if (!isDate(date)) return bad(res, 'Choose a date.');
  if (!(await S.classesFor(req.staff)).includes(classId)) return deny(res);
  const rows = await db.prepare(`SELECT s.id, s.surname, s.other_names, s.admission_no, a.status, a.note FROM students s
    LEFT JOIN attendance a ON a.student_id = s.id AND a.date = ? WHERE s.class_id = ? AND s.active = 1 ORDER BY s.surname, s.other_names`).all(date, classId);
  res.json({ date, class_id: classId, can_edit: await S.canMarkAttendance(req.staff, classId), marked: rows.some((r) => r.status), students: rows });
});

router.put('/attendance', async (req, res) => {
  const classId = int(req.body.class_id); const date = req.body.date;
  if (!(await S.canMarkAttendance(req.staff, classId))) return deny(res);
  if (!isDate(date)) return bad(res, 'Choose a date.');
  const today = new Date().toISOString().slice(0, 10);
  if (date > today) return bad(res, "You can't mark attendance for a future date.");
  const entries = Array.isArray(req.body.entries) ? req.body.entries : [];
  const valid = new Set((await db.prepare('SELECT id FROM students WHERE class_id = ? AND active = 1').all(classId)).map((r) => r.id));
  const alerts = [];
  const label = new Date(date + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  await tx(async () => {
    for (const e of entries) {
      const sid = int(e.student_id);
      if (!valid.has(sid) || !S.ATTENDANCE.includes(e.status)) continue;
      const prev = await db.prepare('SELECT status FROM attendance WHERE student_id = ? AND date = ?').get(sid, date);
      await db.prepare(`INSERT INTO attendance (student_id, date, class_id, status, note, marked_by) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(student_id, date) DO UPDATE SET status = excluded.status, note = excluded.note, class_id = excluded.class_id,
        marked_by = excluded.marked_by, marked_at = datetime('now')`).run(sid, date, classId, e.status, str(e.note, 200) || null, req.staff.id);
      if (e.status !== 'present' && (!prev || prev.status !== e.status)) {
        const st = await db.prepare('SELECT other_names, surname FROM students WHERE id = ?').get(sid);
        const word = { late: 'late', absent: 'absent', excused: 'excused from school', sick: 'absent (sick)' }[e.status];
        const body = `${st.other_names} ${st.surname} was marked ${word} on ${label}.${e.note ? ` Note: ${str(e.note, 200)}` : ''}`;
        for (const pid of await parentsOf(sid)) alerts.push({ parentId: pid, kind: 'attendance', title: 'Attendance alert', body, link: `attendance:${sid}` });
      }
    }
  });
  await notify(alerts);
  res.json({ ok: true, alerts: alerts.length });
});

router.get('/attendance/summary', async (req, res) => {
  const classId = int(req.query.class_id);
  if (!(await S.classesFor(req.staff)).includes(classId)) return deny(res);
  const { session, term } = await S.current();
  const students = await db.prepare('SELECT id, surname, other_names FROM students WHERE class_id = ? AND active = 1 ORDER BY surname, other_names').all(classId);
  const out = [];
  for (const s of students) out.push({ ...s, ...(await S.attendanceSummary(s.id, classId, session, term)) });
  res.json({ session, term, students: out });
});

// ---------- scores ----------
router.get('/score-sheets', async (req, res) => {
  const all = S.has(req.staff, 'exams_officer');
  const rows = await db.prepare(`SELECT cs.class_id, c.name AS class_name, c.level, cs.subject_id, su.name AS subject, st.name AS teacher
    FROM class_subjects cs JOIN classes c ON c.id = cs.class_id JOIN subjects su ON su.id = cs.subject_id LEFT JOIN staff st ON st.id = cs.teacher_id
    ${all ? '' : 'WHERE cs.teacher_id = ?'} ORDER BY c.sort, su.sort, su.name`).all(...(all ? [] : [req.staff.id]));
  res.json(rows);
});

router.get('/scores', async (req, res) => {
  const classId = int(req.query.class_id); const subjectId = int(req.query.subject_id);
  const cur = await S.current();
  const session = req.query.session || cur.session; const term = req.query.term || cur.term;
  const canEnter = await S.canEnterScores(req.staff, classId, subjectId);
  if (!canEnter && !(await S.canViewReports(req.staff, classId))) return deny(res);
  const subj = await db.prepare('SELECT su.name, c.name AS class_name FROM class_subjects cs JOIN subjects su ON su.id = cs.subject_id JOIN classes c ON c.id = cs.class_id WHERE cs.class_id = ? AND cs.subject_id = ?').get(classId, subjectId);
  if (!subj) return bad(res, 'That subject is not offered in this class.', 404);
  const rows = await db.prepare(`SELECT s.id, s.surname, s.other_names, s.admission_no, sc.ca1, sc.ca2, sc.exam FROM students s
    LEFT JOIN scores sc ON sc.student_id = s.id AND sc.subject_id = ? AND sc.academic_session = ? AND sc.term = ?
    WHERE s.class_id = ? AND s.active = 1 ORDER BY s.surname, s.other_names`).all(subjectId, session, term, classId);
  const locked = await S.isPublished(classId, session, term);
  res.json({ ...subj, class_id: classId, subject_id: subjectId, session, term, max: S.MAX, locked, can_edit: !locked && canEnter, students: rows });
});

router.put('/scores', async (req, res) => {
  const classId = int(req.body.class_id); const subjectId = int(req.body.subject_id);
  const session = req.body.session; const term = req.body.term;
  if (!(await S.canEnterScores(req.staff, classId, subjectId))) return deny(res);
  if (!validSession(session) || !S.TERMS.includes(term)) return bad(res, 'Choose a valid session and term.');
  if (await S.isPublished(classId, session, term)) return bad(res, 'Results for this class are published. Ask the principal to unpublish them before changing scores.');
  const valid = new Set((await db.prepare('SELECT id FROM students WHERE class_id = ? AND active = 1').all(classId)).map((r) => r.id));
  const rows = Array.isArray(req.body.rows) ? req.body.rows : [];
  for (const r of rows) {
    for (const k of ['ca1', 'ca2', 'exam']) {
      const v = int(r[k]);
      if (v !== null && (v < 0 || v > S.MAX[k])) return bad(res, `${k === 'exam' ? 'Exam' : k === 'ca1' ? '1st test' : '2nd test'} scores must be between 0 and ${S.MAX[k]}.`);
    }
  }
  await tx(async () => {
    for (const r of rows) {
      const sid = int(r.student_id);
      if (!valid.has(sid)) continue;
      const [ca1, ca2, exam] = [int(r.ca1), int(r.ca2), int(r.exam)];
      if (ca1 === null && ca2 === null && exam === null) {
        await db.prepare('DELETE FROM scores WHERE student_id = ? AND subject_id = ? AND academic_session = ? AND term = ?').run(sid, subjectId, session, term);
        continue;
      }
      await db.prepare(`INSERT INTO scores (student_id, subject_id, academic_session, term, class_id, ca1, ca2, exam, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(student_id, subject_id, academic_session, term) DO UPDATE SET ca1 = excluded.ca1, ca2 = excluded.ca2, exam = excluded.exam,
        class_id = excluded.class_id, updated_by = excluded.updated_by, updated_at = datetime('now')`).run(sid, subjectId, session, term, classId, ca1, ca2, exam, req.staff.id);
    }
  });
  res.json({ ok: true });
});

// ---------- report cards ----------
router.get('/reports', async (req, res) => {
  const classId = int(req.query.class_id);
  const cur = await S.current();
  const session = req.query.session || cur.session; const term = req.query.term || cur.term;
  if (!(await S.canViewReports(req.staff, classId))) return deny(res);
  const subjects = await db.prepare('SELECT su.id, su.name FROM class_subjects cs JOIN subjects su ON su.id = cs.subject_id WHERE cs.class_id = ? ORDER BY su.sort').all(classId);
  const cache = {};
  const students = [];
  for (const s of await db.prepare('SELECT id, surname, other_names, admission_no FROM students WHERE class_id = ? AND active = 1 ORDER BY surname, other_names').all(classId)) {
    const sheet = await S.reportSheet(s.id, session, term, cache);
    const rm = (await db.prepare('SELECT teacher_comment, principal_comment FROM report_remarks WHERE student_id = ? AND academic_session = ? AND term = ?').get(s.id, session, term)) || {};
    students.push({ ...s, subjects: sheet && sheet.class_id === classId ? sheet.subjects.length : 0, average: sheet?.average || 0, position: sheet?.position || '-',
      teacher_comment: Boolean(rm.teacher_comment), principal_comment: Boolean(rm.principal_comment) });
  }
  const coverage = [];
  for (const su of subjects) {
    coverage.push({ ...su, entered: (await db.prepare('SELECT COUNT(*) AS n FROM scores WHERE class_id = ? AND subject_id = ? AND academic_session = ? AND term = ? AND exam IS NOT NULL').get(classId, su.id, session, term)).n });
  }
  res.json({
    class_id: classId, class_name: (await db.prepare('SELECT name FROM classes WHERE id = ?').get(classId))?.name, session, term,
    published: await S.isPublished(classId, session, term), students, coverage,
    can_comment: await S.canWriteTeacherComment(req.staff, classId), can_publish: S.has(req.staff, 'principal'),
  });
});

router.get('/reports/student/:id', async (req, res) => {
  const st = await db.prepare('SELECT * FROM students WHERE id = ?').get(int(req.params.id));
  const cur = await S.current();
  const session = req.query.session || cur.session; const term = req.query.term || cur.term;
  const sheet = st && await S.reportSheet(st.id, session, term);
  if (!sheet) return bad(res, 'No report for this pupil yet.', 404);
  if (!(await S.canViewReports(req.staff, sheet.class_id))) return deny(res);
  res.json({ ...sheet, can_comment: (await S.canWriteTeacherComment(req.staff, sheet.class_id)) && !sheet.published, can_principal: S.has(req.staff, 'principal') && !sheet.published });
});

router.put('/reports/student/:id/remarks', async (req, res) => {
  const st = await db.prepare('SELECT * FROM students WHERE id = ?').get(int(req.params.id));
  if (!st) return bad(res, 'Pupil not found.', 404);
  const { session, term } = req.body;
  if (!validSession(session) || !S.TERMS.includes(term)) return bad(res, 'Choose a valid session and term.');
  const sheet = await S.reportSheet(st.id, session, term);
  const classId = sheet ? sheet.class_id : st.class_id;
  if (await S.isPublished(classId, session, term)) return bad(res, 'This report card is published. Ask the principal to unpublish it first.');
  const teacherOk = await S.canWriteTeacherComment(req.staff, classId);
  const principalOk = S.has(req.staff, 'principal');
  if (!teacherOk && !principalOk) return deny(res);
  const cur = (await db.prepare('SELECT * FROM report_remarks WHERE student_id = ? AND academic_session = ? AND term = ?').get(st.id, session, term)) || {};
  let ratings = cur.ratings || '{}';
  if (teacherOk && req.body.ratings) {
    const allowed = [...S.RATINGS.affective, ...S.RATINGS.psychomotor];
    const clean = {};
    for (const k of allowed) { const v = int(req.body.ratings[k]); if (v >= 1 && v <= 5) clean[k] = v; }
    ratings = JSON.stringify(clean);
  }
  await db.prepare(`INSERT INTO report_remarks (student_id, academic_session, term, teacher_comment, principal_comment, ratings) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(student_id, academic_session, term) DO UPDATE SET teacher_comment = excluded.teacher_comment,
    principal_comment = excluded.principal_comment, ratings = excluded.ratings`).run(
    st.id, session, term,
    teacherOk && req.body.teacher_comment !== undefined ? str(req.body.teacher_comment, 500) : (cur.teacher_comment || null),
    principalOk && req.body.principal_comment !== undefined ? str(req.body.principal_comment, 500) : (cur.principal_comment || null),
    ratings);
  res.json({ ok: true });
});

router.post('/reports/publish', need('principal'), async (req, res) => {
  const classId = int(req.body.class_id); const { session, term } = req.body;
  const cls = await db.prepare('SELECT * FROM classes WHERE id = ?').get(classId);
  if (!cls || !validSession(session) || !S.TERMS.includes(term)) return bad(res, 'Choose a class, session and term.');
  const publish = req.body.published !== false;
  await db.prepare(`INSERT INTO report_status (class_id, academic_session, term, published, published_at, published_by) VALUES (?, ?, ?, ?, datetime('now'), ?)
    ON CONFLICT(class_id, academic_session, term) DO UPDATE SET published = excluded.published, published_at = excluded.published_at, published_by = excluded.published_by`)
    .run(classId, session, term, publish ? 1 : 0, req.staff.id);
  let alerts = 0;
  if (publish) {
    const kids = await db.prepare('SELECT DISTINCT s.id, s.other_names, s.surname FROM scores sc JOIN students s ON s.id = sc.student_id WHERE sc.class_id = ? AND sc.academic_session = ? AND sc.term = ?')
      .all(classId, session, term);
    const items = [];
    for (const k of kids) {
      for (const pid of await parentsOf(k.id)) {
        items.push({ parentId: pid, kind: 'results', title: 'Report card ready', body: `${k.other_names} ${k.surname}'s ${term} report card (${session}) is now available.`, link: `report:${k.id}:${session}:${term}` });
      }
    }
    await notify(items); alerts = items.length;
  }
  res.json({ ok: true, published: publish, alerts });
});

// ---------- messages ----------
async function visibleThreads(staff) {
  const all = await db.prepare(`SELECT t.*, p.name AS parent_name, p.phone AS parent_phone, s.other_names || ' ' || s.surname AS child, c.name AS class_name,
      (SELECT body FROM messages m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1) AS last_body
    FROM threads t JOIN parents p ON p.id = t.parent_id LEFT JOIN students s ON s.id = t.student_id LEFT JOIN classes c ON c.id = t.class_id
    ORDER BY t.last_at DESC, t.id DESC LIMIT 500`).all();
  if (messagesSeeAll(staff)) return all;
  const ids = await S.classesFor(staff);
  return all.filter((t) => t.started_by_staff === staff.id || (t.class_id && ids.includes(t.class_id)));
}

router.get('/threads', async (req, res) => {
  res.json((await visibleThreads(req.staff)).map((t) => ({ ...t, parent_phone: S.localPhone(t.parent_phone) })));
});

router.get('/threads/:id', async (req, res) => {
  const t = (await visibleThreads(req.staff)).find((x) => x.id === int(req.params.id));
  if (!t) return bad(res, 'Conversation not found.', 404);
  await db.prepare('UPDATE threads SET staff_unread = 0 WHERE id = ?').run(t.id);
  const msgs = await db.prepare(`SELECT m.id, m.sender_type, m.body, m.created_at, CASE WHEN m.sender_type = 'staff' THEN st.name ELSE p.name END AS sender
    FROM messages m LEFT JOIN staff st ON m.sender_type = 'staff' AND st.id = m.sender_id LEFT JOIN parents p ON m.sender_type = 'parent' AND p.id = m.sender_id
    WHERE m.thread_id = ? ORDER BY m.id`).all(t.id);
  res.json({ ...t, parent_phone: S.localPhone(t.parent_phone), messages: msgs });
});

async function staffMessage(threadId, staff, body, subject, childName, schoolName) {
  await db.prepare("INSERT INTO messages (thread_id, sender_type, sender_id, body) VALUES (?, 'staff', ?, ?)").run(threadId, staff.id, body);
  await db.prepare("UPDATE threads SET parent_unread = parent_unread + 1, last_at = datetime('now') WHERE id = ?").run(threadId);
  const t = await db.prepare('SELECT parent_id FROM threads WHERE id = ?').get(threadId);
  return { parentId: t.parent_id, kind: 'message', title: `Message: ${subject}`, body: `New message from ${schoolName}${childName ? ` about ${childName}` : ''}: "${body.slice(0, 140)}${body.length > 140 ? '…' : ''}"`, link: `thread:${threadId}` };
}

router.post('/threads/:id/messages', async (req, res) => {
  const t = (await visibleThreads(req.staff)).find((x) => x.id === int(req.params.id));
  if (!t) return bad(res, 'Conversation not found.', 404);
  const body = str(req.body.body, 2000);
  if (!body) return bad(res, 'Type a message first.');
  await notify([await staffMessage(t.id, req.staff, body, t.subject, t.child, await getSetting('school_name'))]);
  res.status(201).json({ ok: true });
});

// Compose: to one pupil's parents, a whole class, or every parent
router.post('/messages', async (req, res) => {
  const subject = str(req.body.subject, 120); const body = str(req.body.body, 2000);
  if (!subject || !body) return bad(res, 'Add a subject and a message.');
  const ids = await S.classesFor(req.staff);
  let targets = []; // [{ parentId, studentId, classId, child }]
  if (req.body.to === 'student') {
    const st = await db.prepare('SELECT * FROM students WHERE id = ? AND active = 1').get(int(req.body.student_id));
    if (!st) return bad(res, 'Choose a pupil.');
    if (!messagesSeeAll(req.staff) && !ids.includes(st.class_id)) return deny(res);
    targets = (await parentsOf(st.id)).map((pid) => ({ parentId: pid, studentId: st.id, classId: st.class_id, child: `${st.other_names} ${st.surname}` }));
  } else if (req.body.to === 'class') {
    const classId = int(req.body.class_id);
    if (!messagesSeeAll(req.staff) && !ids.includes(classId)) return deny(res);
    const seen = new Set();
    for (const st of await db.prepare('SELECT * FROM students WHERE class_id = ? AND active = 1').all(classId)) {
      for (const pid of await parentsOf(st.id)) if (!seen.has(pid)) { seen.add(pid); targets.push({ parentId: pid, studentId: st.id, classId, child: `${st.other_names} ${st.surname}` }); }
    }
  } else if (req.body.to === 'all') {
    if (!messagesSeeAll(req.staff)) return deny(res);
    targets = (await db.prepare('SELECT DISTINCT sp.parent_id FROM student_parents sp JOIN students s ON s.id = sp.student_id AND s.active = 1').all())
      .map((r) => ({ parentId: r.parent_id, studentId: null, classId: null, child: null }));
  } else return bad(res, 'Choose who to send the message to.');
  if (!targets.length) return bad(res, 'No parents are linked to the pupils you chose yet.');
  const schoolName = await getSetting('school_name');
  const alerts = await tx(async () => {
    const out = [];
    for (const t of targets) {
      const id = Number((await db.prepare(`INSERT INTO threads (parent_id, student_id, class_id, subject, started_by, started_by_staff) VALUES (?, ?, ?, ?, 'staff', ?)`)
        .run(t.parentId, t.studentId, t.classId, subject, req.staff.id)).lastInsertRowid);
      out.push(await staffMessage(id, req.staff, body, subject, req.body.to === 'class' ? null : t.child, schoolName));
    }
    return out;
  });
  await notify(alerts);
  res.status(201).json({ sent: targets.length });
});

// ---------- settings ----------
const SETTING_KEYS = ['school_name', 'school_motto', 'school_address', 'school_phones', 'school_email', 'school_whatsapp', 'principal_name', 'principal_title', 'whatsapp_alerts'];

router.get('/settings', async (req, res) => {
  const out = {};
  for (const k of SETTING_KEYS) out[k] = await getSetting(k, '');
  const { session, term } = await S.current();
  res.json({ ...out, current_session: session, current_term: term, term_dates: await S.termDates(session, term), has_signature: Boolean(await getSetting('signature_file')), whatsapp_connected: whatsappEnabled() });
});

router.put('/settings', need('admin'), async (req, res) => {
  const b = req.body;
  if (b.current_session !== undefined && !validSession(b.current_session)) return bad(res, 'Session must look like 2026/2027.');
  if (b.current_term !== undefined && !S.TERMS.includes(b.current_term)) return bad(res, 'Choose a term.');
  if (b.school_email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.school_email)) return bad(res, 'Enter a valid email address.');
  if (b.school_whatsapp) { const w = S.normalizePhone(b.school_whatsapp); if (!w) return bad(res, 'Enter a valid WhatsApp number.'); b.school_whatsapp = w; }
  const dates = b.term_dates || {};
  for (const k of ['start', 'end', 'next_begins']) if (dates[k] && !isDate(dates[k])) return bad(res, 'Enter term dates as YYYY-MM-DD.');
  if (dates.start && dates.end && dates.start > dates.end) return bad(res, 'The term must end after it starts.');
  for (const k of SETTING_KEYS) if (b[k] !== undefined) await setSetting(k, k === 'whatsapp_alerts' ? (b[k] ? '1' : '0') : str(b[k], 300));
  if (b.current_session !== undefined) await setSetting('current_session', b.current_session);
  if (b.current_term !== undefined) await setSetting('current_term', b.current_term);
  if (b.term_dates) {
    const { session, term } = await S.current();
    await setSetting(`term_dates:${session}:${term}`, JSON.stringify({ start: dates.start || '', end: dates.end || '', next_begins: dates.next_begins || '' }));
  }
  res.json({ ok: true });
});

// The signature image is stored in the database (uploads table), so the server needs no disk.
const sigUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 1024 * 1024 },
  fileFilter: (req, f, cb) => (['image/png', 'image/jpeg'].includes(f.mimetype) && /\.(png|jpe?g)$/i.test(f.originalname) ? cb(null, true) : cb(new Error('Upload a PNG or JPG image.'))),
});

router.post('/signature', need('principal'), (req, res, next) => {
  sigUpload.single('signature')(req, res, async (err) => {
    try {
      if (err) return bad(res, err.code === 'LIMIT_FILE_SIZE' ? 'The image must be 1 MB or smaller.' : err.message);
      if (!req.file) return bad(res, 'Choose an image of the signature.');
      await db.prepare(`INSERT INTO uploads (name, mime, data) VALUES ('signature', ?, ?)
        ON CONFLICT(name) DO UPDATE SET mime = excluded.mime, data = excluded.data, created_at = datetime('now')`).run(req.file.mimetype, req.file.buffer);
      await setSetting('signature_file', 'signature');
      res.json({ ok: true });
    } catch (e) { next(e); }
  });
});

router.delete('/signature', need('principal'), async (req, res) => {
  await db.prepare("DELETE FROM uploads WHERE name = 'signature'").run();
  await setSetting('signature_file', '');
  res.json({ ok: true });
});

router.get('/whatsapp-log', need('admin'), async (req, res) => {
  res.json((await db.prepare('SELECT id, phone, text, status, error, created_at FROM whatsapp_log ORDER BY id DESC LIMIT 100').all()).map((r) => ({ ...r, phone: S.localPhone(r.phone) })));
});

// Backup: every table as JSON (passwords stay hashed; sessions are left out).
const BACKUP_TABLES = ['settings', 'staff', 'classes', 'subjects', 'class_subjects', 'students', 'parents', 'student_parents', 'attendance',
  'scores', 'report_remarks', 'report_status', 'threads', 'messages', 'notifications', 'whatsapp_log', 'uploads'];
router.get('/backup', need('admin'), async (req, res) => {
  const out = { exported_at: new Date().toISOString(), school: await getSetting('school_name'), tables: {} };
  for (const t of BACKUP_TABLES) {
    const rows = await db.prepare(`SELECT * FROM ${t}`).all();
    out.tables[t] = t === 'uploads' ? rows.map((r) => ({ ...r, data: Buffer.from(r.data).toString('base64') })) : rows;
  }
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="achievers-backup-${new Date().toISOString().slice(0, 10)}.json"`);
  res.send(JSON.stringify(out));
});

module.exports = router;
