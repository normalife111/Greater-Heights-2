const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { db, verifyPassword, hashPassword, getSetting, setSetting, tx, DATA_DIR } = require('../db');
const { startSession, endSession, endAllSessions, requireStaff, rateLimit } = require('../lib/auth');
const S = require('../lib/school');
const { notify, parentsOf, whatsappEnabled } = require('../lib/notify');

const router = express.Router();
const UPLOADS = path.join(DATA_DIR, 'uploads');
const str = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const int = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Math.round(Number(v)));
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const deny = (res) => bad(res, "You don't have permission to do that.", 403);
const validSession = (s) => /^\d{4}\/\d{4}$/.test(s || '');
const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !Number.isNaN(Date.parse(d));
const fullName = (s) => `${s.surname} ${s.other_names}`;
const need = (...roles) => (req, res, next) => (S.has(req.staff, ...roles) ? next() : deny(res));
const messagesSeeAll = (s) => S.has(s, 'principal', 'front_desk');

// ---------- auth ----------
router.post('/login', rateLimit('staff-login', 10), (req, res) => {
  const s = db.prepare('SELECT * FROM staff WHERE username = ? AND active = 1').get(str(req.body.username, 60).toLowerCase());
  if (!s || !verifyPassword(req.body.password || '', s.password_hash)) return bad(res, 'Incorrect username or password.', 401);
  startSession(req, res, 'staff', s.id);
  res.json({ ok: true, must_change: Boolean(s.must_change) });
});
router.post('/logout', (req, res) => { endSession(req, res, 'staff'); res.json({ ok: true }); });

router.use(requireStaff);

router.get('/me', (req, res) => {
  const ids = S.classesFor(req.staff);
  const ct = S.classTeacherOf(req.staff);
  const classes = db.prepare('SELECT id, name, level FROM classes ORDER BY sort, name').all()
    .filter((c) => ids.includes(c.id)).map((c) => ({ ...c, is_class_teacher: ct.includes(c.id) }));
  res.json({
    ...req.staff, classes, role_names: S.ROLES, terms: S.TERMS, levels: S.LEVELS, max: S.MAX, ratings: S.RATINGS,
    current: S.current(), whatsapp: whatsappEnabled(), school_name: getSetting('school_name'),
  });
});

router.post('/change-password', (req, res) => {
  const s = db.prepare('SELECT * FROM staff WHERE id = ?').get(req.staff.id);
  if (!verifyPassword(req.body.current || '', s.password_hash)) return bad(res, 'Your current password is incorrect.');
  if (String(req.body.next || '').length < 8) return bad(res, 'Choose a password of at least 8 characters.');
  db.prepare('UPDATE staff SET password_hash = ?, must_change = 0 WHERE id = ?').run(hashPassword(req.body.next), s.id);
  res.json({ ok: true });
});

// ---------- dashboard ----------
router.get('/dashboard', (req, res) => {
  const { session, term } = S.current();
  const today = new Date().toISOString().slice(0, 10);
  const ids = S.classesFor(req.staff);
  const classes = db.prepare(`SELECT c.id, c.name, c.level, st.name AS class_teacher,
      (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id AND s.active = 1) AS students,
      (SELECT COUNT(*) FROM attendance a WHERE a.class_id = c.id AND a.date = ?) AS marked,
      (SELECT COUNT(*) FROM attendance a WHERE a.class_id = c.id AND a.date = ? AND a.status != 'present') AS not_present,
      (SELECT published FROM report_status r WHERE r.class_id = c.id AND r.academic_session = ? AND r.term = ?) AS published
    FROM classes c LEFT JOIN staff st ON st.id = c.class_teacher_id ORDER BY c.sort, c.name`).all(today, today, session, term)
    .filter((c) => ids.includes(c.id));
  res.json({
    session, term, today, classes,
    totals: {
      students: db.prepare('SELECT COUNT(*) AS n FROM students WHERE active = 1').get().n,
      parents: db.prepare('SELECT COUNT(*) AS n FROM parents').get().n,
      staff: db.prepare('SELECT COUNT(*) AS n FROM staff WHERE active = 1').get().n,
      unread_messages: visibleThreads(req.staff).reduce((a, t) => a + (t.staff_unread ? 1 : 0), 0),
    },
    whatsapp: whatsappEnabled(),
  });
});

// ---------- classes & subjects ----------
router.get('/classes', (req, res) => {
  const ids = S.classesFor(req.staff);
  res.json(db.prepare(`SELECT c.*, st.name AS class_teacher, (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id AND s.active = 1) AS students
    FROM classes c LEFT JOIN staff st ON st.id = c.class_teacher_id ORDER BY c.sort, c.name`).all().map((c) => ({ ...c, mine: ids.includes(c.id) })));
});

router.post('/classes', need('admin'), (req, res) => {
  const name = str(req.body.name, 40); const level = req.body.level;
  if (!name || !S.LEVELS[level]) return bad(res, 'Give the class a name and level.');
  try {
    const id = Number(db.prepare('INSERT INTO classes (name, level, sort) VALUES (?, ?, (SELECT COALESCE(MAX(sort), 0) + 1 FROM classes))').run(name, level).lastInsertRowid);
    db.prepare('INSERT INTO class_subjects (class_id, subject_id) SELECT ?, id FROM subjects WHERE level = ?').run(id, level);
    res.status(201).json({ id });
  } catch (e) { bad(res, 'A class with that name already exists.'); }
});

router.patch('/classes/:id', need('admin'), (req, res) => {
  const c = db.prepare('SELECT * FROM classes WHERE id = ?').get(int(req.params.id));
  if (!c) return bad(res, 'Class not found.', 404);
  const teacher = req.body.class_teacher_id === undefined ? c.class_teacher_id : int(req.body.class_teacher_id);
  if (teacher && !db.prepare('SELECT 1 FROM staff WHERE id = ? AND active = 1').get(teacher)) return bad(res, 'Choose a staff member.');
  try {
    db.prepare('UPDATE classes SET name = ?, class_teacher_id = ? WHERE id = ?').run(str(req.body.name, 40) || c.name, teacher, c.id);
  } catch (e) { return bad(res, 'A class with that name already exists.'); }
  if (teacher) addRole(teacher, 'class_teacher');
  res.json({ ok: true });
});

router.delete('/classes/:id', need('admin'), (req, res) => {
  const id = int(req.params.id);
  if (db.prepare('SELECT 1 FROM students WHERE class_id = ? AND active = 1').get(id)) return bad(res, 'Move the pupils in this class first.');
  db.prepare('DELETE FROM classes WHERE id = ?').run(id);
  res.json({ ok: true });
});

router.get('/subjects', (req, res) => {
  res.json(db.prepare('SELECT * FROM subjects ORDER BY level, sort, name').all());
});

router.post('/subjects', need('admin'), (req, res) => {
  const name = str(req.body.name, 60); const level = req.body.level;
  if (!name || !S.LEVELS[level]) return bad(res, 'Give the subject a name and level.');
  try {
    const id = Number(db.prepare('INSERT INTO subjects (name, level, sort) VALUES (?, ?, (SELECT COALESCE(MAX(sort), 0) + 1 FROM subjects))').run(name, level).lastInsertRowid);
    db.prepare('INSERT INTO class_subjects (class_id, subject_id) SELECT id, ? FROM classes WHERE level = ?').run(id, level);
    res.status(201).json({ id });
  } catch (e) { bad(res, 'That subject already exists for this level.'); }
});

router.delete('/subjects/:id', need('admin'), (req, res) => {
  const id = int(req.params.id);
  if (db.prepare('SELECT 1 FROM scores WHERE subject_id = ? AND (ca1 IS NOT NULL OR ca2 IS NOT NULL OR exam IS NOT NULL)').get(id)) {
    return bad(res, 'This subject already has scores, so it can\'t be deleted. Remove it from classes instead.');
  }
  db.prepare('DELETE FROM subjects WHERE id = ?').run(id);
  res.json({ ok: true });
});

router.get('/classes/:id/subjects', (req, res) => {
  const c = db.prepare('SELECT * FROM classes WHERE id = ?').get(int(req.params.id));
  if (!c) return bad(res, 'Class not found.', 404);
  res.json(db.prepare(`SELECT su.id AS subject_id, su.name, cs.teacher_id, st.name AS teacher, cs.class_id IS NOT NULL AS offered
    FROM subjects su LEFT JOIN class_subjects cs ON cs.subject_id = su.id AND cs.class_id = ? LEFT JOIN staff st ON st.id = cs.teacher_id
    WHERE su.level = ? ORDER BY su.sort, su.name`).all(c.id, c.level));
});

router.put('/classes/:id/subjects', need('admin'), (req, res) => {
  const c = db.prepare('SELECT * FROM classes WHERE id = ?').get(int(req.params.id));
  if (!c) return bad(res, 'Class not found.', 404);
  const items = Array.isArray(req.body.items) ? req.body.items : [];
  tx(() => {
    for (const it of items) {
      const sid = int(it.subject_id);
      const sub = db.prepare('SELECT * FROM subjects WHERE id = ? AND level = ?').get(sid, c.level);
      if (!sub) continue;
      if (!it.offered) { db.prepare('DELETE FROM class_subjects WHERE class_id = ? AND subject_id = ?').run(c.id, sid); continue; }
      const teacher = int(it.teacher_id);
      db.prepare(`INSERT INTO class_subjects (class_id, subject_id, teacher_id) VALUES (?, ?, ?)
        ON CONFLICT(class_id, subject_id) DO UPDATE SET teacher_id = excluded.teacher_id`).run(c.id, sid, teacher);
      if (teacher) addRole(teacher, 'subject_teacher');
    }
  });
  res.json({ ok: true });
});

function addRole(staffId, role) {
  const s = db.prepare('SELECT roles FROM staff WHERE id = ?').get(staffId);
  if (!s) return;
  const roles = s.roles ? s.roles.split(',') : [];
  if (!roles.includes(role)) db.prepare('UPDATE staff SET roles = ? WHERE id = ?').run([...roles, role].join(','), staffId);
}

// ---------- staff accounts ----------
router.get('/staff', (req, res) => {
  const rows = db.prepare('SELECT id, name, username, phone, email, roles, active, created_at FROM staff ORDER BY active DESC, name').all();
  if (!S.isAdmin(req.staff)) return res.json(rows.filter((r) => r.active).map(({ id, name }) => ({ id, name })));
  res.json(rows.map((r) => ({ ...r, roles: r.roles ? r.roles.split(',') : [], phone: S.localPhone(r.phone) })));
});

function cleanRoles(list) {
  return [...new Set((Array.isArray(list) ? list : []).filter((r) => S.ROLES[r]))];
}

router.post('/staff', need('admin'), (req, res) => {
  const name = str(req.body.name, 100); const username = str(req.body.username, 40).toLowerCase();
  if (!name) return bad(res, 'Enter the staff member\'s name.');
  if (!/^[a-z0-9._-]{3,40}$/.test(username)) return bad(res, 'Username: at least 3 letters or numbers (dots, dashes and underscores allowed).');
  const roles = cleanRoles(req.body.roles);
  if (!roles.length) return bad(res, 'Choose at least one role.');
  const phone = req.body.phone ? S.normalizePhone(req.body.phone) : null;
  if (req.body.phone && !phone) return bad(res, 'Enter a valid Nigerian phone number.');
  const password = S.tempPassword();
  try {
    db.prepare('INSERT INTO staff (name, username, phone, email, roles, password_hash) VALUES (?, ?, ?, ?, ?, ?)')
      .run(name, username, phone, str(req.body.email, 120) || null, roles.join(','), hashPassword(password));
  } catch (e) { return bad(res, 'That username is already taken.'); }
  res.status(201).json({ username, password });
});

router.patch('/staff/:id', need('admin'), (req, res) => {
  const s = db.prepare('SELECT * FROM staff WHERE id = ?').get(int(req.params.id));
  if (!s) return bad(res, 'Staff member not found.', 404);
  const roles = req.body.roles === undefined ? (s.roles ? s.roles.split(',') : []) : cleanRoles(req.body.roles);
  if (s.id === req.staff.id && !roles.includes('admin')) return bad(res, "You can't remove your own administrator role.");
  if (s.id === req.staff.id && req.body.active === false) return bad(res, "You can't deactivate your own account.");
  const phone = req.body.phone === undefined ? s.phone : (req.body.phone ? S.normalizePhone(req.body.phone) : null);
  if (req.body.phone && !phone) return bad(res, 'Enter a valid Nigerian phone number.');
  const active = req.body.active === undefined ? s.active : (req.body.active ? 1 : 0);
  db.prepare('UPDATE staff SET name = ?, phone = ?, email = ?, roles = ?, active = ? WHERE id = ?')
    .run(str(req.body.name, 100) || s.name, phone, req.body.email === undefined ? s.email : (str(req.body.email, 120) || null), roles.join(','), active, s.id);
  if (!active) {
    endAllSessions('staff', s.id);
    db.prepare('UPDATE classes SET class_teacher_id = NULL WHERE class_teacher_id = ?').run(s.id);
    db.prepare('UPDATE class_subjects SET teacher_id = NULL WHERE teacher_id = ?').run(s.id);
  }
  res.json({ ok: true });
});

router.post('/staff/:id/reset-password', need('admin'), (req, res) => {
  const s = db.prepare('SELECT * FROM staff WHERE id = ?').get(int(req.params.id));
  if (!s) return bad(res, 'Staff member not found.', 404);
  const password = S.tempPassword();
  db.prepare('UPDATE staff SET password_hash = ?, must_change = 1 WHERE id = ?').run(hashPassword(password), s.id);
  endAllSessions('staff', s.id);
  res.json({ username: s.username, password });
});

// ---------- pupils & parents ----------
function canSeeStudent(staff, st) {
  return S.has(staff, 'front_desk', 'principal', 'exams_officer') || S.classesFor(staff).includes(st.class_id);
}

router.get('/students', (req, res) => {
  const ids = S.classesFor(req.staff);
  let sql = `SELECT s.*, c.name AS class_name,
      (SELECT GROUP_CONCAT(p.name || ' (' || p.phone || ')', '; ') FROM parents p JOIN student_parents sp ON sp.parent_id = p.id WHERE sp.student_id = s.id) AS parents
    FROM students s LEFT JOIN classes c ON c.id = s.class_id WHERE 1 = 1`;
  const args = [];
  if (req.query.include_left !== '1') sql += ' AND s.active = 1';
  if (req.query.class_id) { sql += ' AND s.class_id = ?'; args.push(int(req.query.class_id)); }
  if (req.query.q) { const q = `%${str(req.query.q, 60)}%`; sql += ' AND (s.surname LIKE ? OR s.other_names LIKE ? OR s.admission_no LIKE ?)'; args.push(q, q, q); }
  const rows = db.prepare(sql + ' ORDER BY c.sort, s.surname, s.other_names').all(...args)
    .filter((s) => S.has(req.staff, 'front_desk', 'principal', 'exams_officer') || ids.includes(s.class_id))
    .map((s) => ({ ...s, parents: (s.parents || '').replace(/\((234)(\d+)\)/g, (m, a, b) => `(0${b})`) }));
  res.json(rows);
});

router.get('/students/:id', (req, res) => {
  const st = db.prepare('SELECT s.*, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id = s.class_id WHERE s.id = ?').get(int(req.params.id));
  if (!st || !canSeeStudent(req.staff, st)) return bad(res, 'Pupil not found.', 404);
  const parents = db.prepare('SELECT p.id, p.name, p.phone, p.email FROM parents p JOIN student_parents sp ON sp.parent_id = p.id WHERE sp.student_id = ?')
    .all(st.id).map((p) => ({ ...p, phone: S.localPhone(p.phone) }));
  res.json({ ...st, parents });
});

// Find or create a parent by phone; returns { id, created, password? }
function upsertParent({ name, phone, email }) {
  const p = S.normalizePhone(phone);
  if (!p) throw new Error(`"${phone}" is not a valid Nigerian phone number.`);
  const existing = db.prepare('SELECT * FROM parents WHERE phone = ?').get(p);
  if (existing) {
    if (email && !existing.email) db.prepare('UPDATE parents SET email = ? WHERE id = ?').run(email, existing.id);
    return { id: existing.id, created: false, name: existing.name, phone: S.localPhone(p) };
  }
  if (!str(name)) throw new Error(`Enter the parent's name for ${S.localPhone(p)}.`);
  const password = S.tempPassword();
  const id = Number(db.prepare('INSERT INTO parents (name, phone, email, password_hash) VALUES (?, ?, ?, ?)')
    .run(str(name, 100), p, str(email, 120) || null, hashPassword(password)).lastInsertRowid);
  return { id, created: true, name: str(name, 100), phone: S.localPhone(p), password };
}

function validateStudent(b, { partial = false } = {}) {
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
    if (!db.prepare('SELECT 1 FROM classes WHERE id = ?').get(out.class_id)) throw new Error('Choose a class.');
  }
  return out;
}

router.post('/students', need('front_desk'), (req, res) => {
  try {
    const logins = [];
    const id = tx(() => {
      const v = validateStudent(req.body);
      if (db.prepare('SELECT 1 FROM students WHERE admission_no = ?').get(v.admission_no)) throw new Error('That admission number is already used.');
      const sid = Number(db.prepare('INSERT INTO students (admission_no, surname, other_names, gender, dob, class_id) VALUES (?, ?, ?, ?, ?, ?)')
        .run(v.admission_no, v.surname, v.other_names, v.gender, v.dob || null, v.class_id).lastInsertRowid);
      for (const p of (req.body.parents || []).filter((x) => x && x.phone)) {
        const r = upsertParent(p);
        db.prepare('INSERT OR IGNORE INTO student_parents (student_id, parent_id) VALUES (?, ?)').run(sid, r.id);
        logins.push(r);
      }
      return sid;
    });
    res.status(201).json({ id, parents: logins });
  } catch (e) { bad(res, e.message); }
});

router.patch('/students/:id', need('front_desk'), (req, res) => {
  const st = db.prepare('SELECT * FROM students WHERE id = ?').get(int(req.params.id));
  if (!st) return bad(res, 'Pupil not found.', 404);
  try {
    const v = { ...st, ...validateStudent(req.body, { partial: true }) };
    if (req.body.active !== undefined) v.active = req.body.active ? 1 : 0;
    db.prepare('UPDATE students SET admission_no = ?, surname = ?, other_names = ?, gender = ?, dob = ?, class_id = ?, active = ? WHERE id = ?')
      .run(v.admission_no, v.surname, v.other_names, v.gender, v.dob || null, v.class_id, v.active, st.id);
    res.json({ ok: true });
  } catch (e) { bad(res, String(e.message).includes('UNIQUE') ? 'That admission number is already used.' : e.message); }
});

router.post('/students/:id/parents', need('front_desk'), (req, res) => {
  const st = db.prepare('SELECT * FROM students WHERE id = ?').get(int(req.params.id));
  if (!st) return bad(res, 'Pupil not found.', 404);
  try {
    const r = upsertParent(req.body);
    db.prepare('INSERT OR IGNORE INTO student_parents (student_id, parent_id) VALUES (?, ?)').run(st.id, r.id);
    res.status(201).json(r);
  } catch (e) { bad(res, e.message); }
});

router.delete('/students/:id/parents/:pid', need('front_desk'), (req, res) => {
  db.prepare('DELETE FROM student_parents WHERE student_id = ? AND parent_id = ?').run(int(req.params.id), int(req.params.pid));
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

router.post('/students/import', need('front_desk'), (req, res) => {
  const rows = parseCsv(String(req.body.csv || ''));
  if (rows.length < 2) return bad(res, 'The file needs a header row and at least one pupil.');
  const head = rows[0].map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''));
  const col = (r, ...names) => { for (const n of names) { const i = head.indexOf(n); if (i >= 0) return (r[i] || '').trim(); } return ''; };
  const classes = Object.fromEntries(db.prepare('SELECT id, name FROM classes').all().map((c) => [c.name.toLowerCase().replace(/\s+/g, ' '), c.id]));
  const errors = []; const logins = []; let added = 0; let updated = 0;
  try {
    tx(() => {
      rows.slice(1).forEach((r, i) => {
        const line = i + 2;
        try {
          const clsName = col(r, 'class', 'class_name', 'class_and_arm').toLowerCase().replace(/\s+/g, ' ');
          const dobRaw = col(r, 'date_of_birth', 'dob');
          let dob = '';
          if (dobRaw) {
            const m = dobRaw.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
            dob = m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : dobRaw;
          }
          const v = validateStudent({
            admission_no: col(r, 'admission_number', 'admission_no', 'admission'), surname: col(r, 'surname', 'last_name'),
            other_names: col(r, 'other_names', 'first_and_middle_names', 'first_name', 'first_names'), gender: col(r, 'gender', 'sex'),
            dob, class_id: classes[clsName],
          });
          const existing = db.prepare('SELECT id FROM students WHERE admission_no = ?').get(v.admission_no);
          let sid;
          if (existing) {
            db.prepare('UPDATE students SET surname = ?, other_names = ?, gender = ?, dob = ?, class_id = ?, active = 1 WHERE id = ?')
              .run(v.surname, v.other_names, v.gender, v.dob || null, v.class_id, existing.id);
            sid = existing.id; updated++;
          } else {
            sid = Number(db.prepare('INSERT INTO students (admission_no, surname, other_names, gender, dob, class_id) VALUES (?, ?, ?, ?, ?, ?)')
              .run(v.admission_no, v.surname, v.other_names, v.gender, v.dob || null, v.class_id).lastInsertRowid);
            added++;
          }
          for (const [n, p, e] of [['parent_name', 'parent_phone', 'parent_email'], ['parent2_name', 'parent2_phone', 'parent2_email']]) {
            const phone = col(r, p, p.replace('phone', 'phone_number'));
            if (!phone) continue;
            const pr = upsertParent({ name: col(r, n), phone, email: col(r, e) });
            db.prepare('INSERT OR IGNORE INTO student_parents (student_id, parent_id) VALUES (?, ?)').run(sid, pr.id);
            if (pr.created) logins.push(pr);
          }
        } catch (e) { errors.push(`Row ${line}: ${e.message}`); }
      });
      if (errors.length) throw new Error('rollback');
    });
  } catch (e) {
    if (e.message !== 'rollback') throw e;
    return res.status(400).json({ error: 'Nothing was imported. Fix these rows and try again.', errors: errors.slice(0, 50) });
  }
  res.json({ added, updated, parents: logins });
});

router.post('/students/promote', need('admin'), (req, res) => {
  const from = db.prepare('SELECT * FROM classes WHERE id = ?').get(int(req.body.from_class_id));
  if (!from) return bad(res, 'Choose the class to move pupils from.');
  if (req.body.to_class_id === 'left') {
    const n = db.prepare('UPDATE students SET active = 0 WHERE class_id = ? AND active = 1').run(from.id).changes;
    return res.json({ moved: n, left: true });
  }
  const to = db.prepare('SELECT * FROM classes WHERE id = ?').get(int(req.body.to_class_id));
  if (!to || to.id === from.id) return bad(res, 'Choose a different class to move them to.');
  const n = db.prepare('UPDATE students SET class_id = ? WHERE class_id = ? AND active = 1').run(to.id, from.id).changes;
  res.json({ moved: n });
});

router.get('/parents', need('front_desk'), (req, res) => {
  let sql = `SELECT p.id, p.name, p.phone, p.email, p.must_change, p.created_at,
    (SELECT GROUP_CONCAT(s.other_names || ' ' || s.surname, ', ') FROM students s JOIN student_parents sp ON sp.student_id = s.id WHERE sp.parent_id = p.id AND s.active = 1) AS children
    FROM parents p WHERE 1 = 1`;
  const args = [];
  if (req.query.q) {
    const q = `%${str(req.query.q, 60)}%`; const ph = S.normalizePhone(req.query.q);
    sql += ' AND (p.name LIKE ? OR p.phone LIKE ? OR p.email LIKE ?)'; args.push(q, ph ? `%${ph}%` : q, q);
  }
  res.json(db.prepare(sql + ' ORDER BY p.name LIMIT 500').all(...args).map((p) => ({ ...p, phone: S.localPhone(p.phone) })));
});

router.patch('/parents/:id', need('front_desk'), (req, res) => {
  const p = db.prepare('SELECT * FROM parents WHERE id = ?').get(int(req.params.id));
  if (!p) return bad(res, 'Parent not found.', 404);
  const phone = req.body.phone ? S.normalizePhone(req.body.phone) : p.phone;
  if (!phone) return bad(res, 'Enter a valid Nigerian phone number.');
  try {
    db.prepare('UPDATE parents SET name = ?, phone = ?, email = ? WHERE id = ?')
      .run(str(req.body.name, 100) || p.name, phone, req.body.email === undefined ? p.email : (str(req.body.email, 120) || null), p.id);
  } catch (e) { return bad(res, 'Another parent already uses that phone number.'); }
  res.json({ ok: true });
});

router.post('/parents/:id/reset-password', need('front_desk'), (req, res) => {
  const p = db.prepare('SELECT * FROM parents WHERE id = ?').get(int(req.params.id));
  if (!p) return bad(res, 'Parent not found.', 404);
  const password = S.tempPassword();
  db.prepare('UPDATE parents SET password_hash = ?, must_change = 1 WHERE id = ?').run(hashPassword(password), p.id);
  endAllSessions('parent', p.id);
  res.json({ name: p.name, phone: S.localPhone(p.phone), password });
});

// ---------- attendance ----------
router.get('/attendance', (req, res) => {
  const classId = int(req.query.class_id); const date = req.query.date;
  if (!isDate(date)) return bad(res, 'Choose a date.');
  if (!S.classesFor(req.staff).includes(classId)) return deny(res);
  const rows = db.prepare(`SELECT s.id, s.surname, s.other_names, s.admission_no, a.status, a.note FROM students s
    LEFT JOIN attendance a ON a.student_id = s.id AND a.date = ? WHERE s.class_id = ? AND s.active = 1 ORDER BY s.surname, s.other_names`).all(date, classId);
  res.json({ date, class_id: classId, can_edit: S.canMarkAttendance(req.staff, classId), marked: rows.some((r) => r.status), students: rows });
});

router.put('/attendance', (req, res) => {
  const classId = int(req.body.class_id); const date = req.body.date;
  if (!S.canMarkAttendance(req.staff, classId)) return deny(res);
  if (!isDate(date)) return bad(res, 'Choose a date.');
  const today = new Date().toISOString().slice(0, 10);
  if (date > today) return bad(res, "You can't mark attendance for a future date.");
  const entries = Array.isArray(req.body.entries) ? req.body.entries : [];
  const valid = new Set(db.prepare('SELECT id FROM students WHERE class_id = ? AND active = 1').all(classId).map((r) => r.id));
  const alerts = [];
  const label = new Date(date + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  tx(() => {
    for (const e of entries) {
      const sid = int(e.student_id);
      if (!valid.has(sid) || !S.ATTENDANCE.includes(e.status)) continue;
      const prev = db.prepare('SELECT status FROM attendance WHERE student_id = ? AND date = ?').get(sid, date);
      db.prepare(`INSERT INTO attendance (student_id, date, class_id, status, note, marked_by) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(student_id, date) DO UPDATE SET status = excluded.status, note = excluded.note, class_id = excluded.class_id,
        marked_by = excluded.marked_by, marked_at = datetime('now')`).run(sid, date, classId, e.status, str(e.note, 200) || null, req.staff.id);
      if (e.status !== 'present' && (!prev || prev.status !== e.status)) {
        const st = db.prepare('SELECT other_names, surname FROM students WHERE id = ?').get(sid);
        const word = { late: 'late', absent: 'absent', excused: 'excused from school', sick: 'absent (sick)' }[e.status];
        const body = `${st.other_names} ${st.surname} was marked ${word} on ${label}.${e.note ? ` Note: ${str(e.note, 200)}` : ''}`;
        for (const pid of parentsOf(sid)) alerts.push({ parentId: pid, kind: 'attendance', title: 'Attendance alert', body, link: `attendance:${sid}` });
      }
    }
  });
  notify(alerts);
  res.json({ ok: true, alerts: alerts.length });
});

router.get('/attendance/summary', (req, res) => {
  const classId = int(req.query.class_id);
  if (!S.classesFor(req.staff).includes(classId)) return deny(res);
  const { session, term } = S.current();
  const students = db.prepare('SELECT id, surname, other_names FROM students WHERE class_id = ? AND active = 1 ORDER BY surname, other_names').all(classId);
  res.json({ session, term, students: students.map((s) => ({ ...s, ...S.attendanceSummary(s.id, classId, session, term) })) });
});

// ---------- scores ----------
router.get('/score-sheets', (req, res) => {
  const all = S.has(req.staff, 'exams_officer');
  const rows = db.prepare(`SELECT cs.class_id, c.name AS class_name, c.level, cs.subject_id, su.name AS subject, st.name AS teacher
    FROM class_subjects cs JOIN classes c ON c.id = cs.class_id JOIN subjects su ON su.id = cs.subject_id LEFT JOIN staff st ON st.id = cs.teacher_id
    ${all ? '' : 'WHERE cs.teacher_id = ?'} ORDER BY c.sort, su.sort, su.name`).all(...(all ? [] : [req.staff.id]));
  res.json(rows);
});

router.get('/scores', (req, res) => {
  const classId = int(req.query.class_id); const subjectId = int(req.query.subject_id);
  const session = req.query.session || S.current().session; const term = req.query.term || S.current().term;
  if (!S.canEnterScores(req.staff, classId, subjectId) && !S.canViewReports(req.staff, classId)) return deny(res);
  const subj = db.prepare('SELECT su.name, c.name AS class_name FROM class_subjects cs JOIN subjects su ON su.id = cs.subject_id JOIN classes c ON c.id = cs.class_id WHERE cs.class_id = ? AND cs.subject_id = ?').get(classId, subjectId);
  if (!subj) return bad(res, 'That subject is not offered in this class.', 404);
  const rows = db.prepare(`SELECT s.id, s.surname, s.other_names, s.admission_no, sc.ca1, sc.ca2, sc.exam FROM students s
    LEFT JOIN scores sc ON sc.student_id = s.id AND sc.subject_id = ? AND sc.academic_session = ? AND sc.term = ?
    WHERE s.class_id = ? AND s.active = 1 ORDER BY s.surname, s.other_names`).all(subjectId, session, term, classId);
  const locked = S.isPublished(classId, session, term);
  res.json({ ...subj, class_id: classId, subject_id: subjectId, session, term, max: S.MAX, locked, can_edit: !locked && S.canEnterScores(req.staff, classId, subjectId), students: rows });
});

router.put('/scores', (req, res) => {
  const classId = int(req.body.class_id); const subjectId = int(req.body.subject_id);
  const session = req.body.session; const term = req.body.term;
  if (!S.canEnterScores(req.staff, classId, subjectId)) return deny(res);
  if (!validSession(session) || !S.TERMS.includes(term)) return bad(res, 'Choose a valid session and term.');
  if (S.isPublished(classId, session, term)) return bad(res, 'Results for this class are published. Ask the principal to unpublish them before changing scores.');
  const valid = new Set(db.prepare('SELECT id FROM students WHERE class_id = ? AND active = 1').all(classId).map((r) => r.id));
  const rows = Array.isArray(req.body.rows) ? req.body.rows : [];
  for (const r of rows) {
    for (const k of ['ca1', 'ca2', 'exam']) {
      const v = int(r[k]);
      if (v !== null && (v < 0 || v > S.MAX[k])) return bad(res, `${k === 'exam' ? 'Exam' : k === 'ca1' ? '1st test' : '2nd test'} scores must be between 0 and ${S.MAX[k]}.`);
    }
  }
  tx(() => {
    for (const r of rows) {
      const sid = int(r.student_id);
      if (!valid.has(sid)) continue;
      const [ca1, ca2, exam] = [int(r.ca1), int(r.ca2), int(r.exam)];
      if (ca1 === null && ca2 === null && exam === null) {
        db.prepare('DELETE FROM scores WHERE student_id = ? AND subject_id = ? AND academic_session = ? AND term = ?').run(sid, subjectId, session, term);
        continue;
      }
      db.prepare(`INSERT INTO scores (student_id, subject_id, academic_session, term, class_id, ca1, ca2, exam, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(student_id, subject_id, academic_session, term) DO UPDATE SET ca1 = excluded.ca1, ca2 = excluded.ca2, exam = excluded.exam,
        class_id = excluded.class_id, updated_by = excluded.updated_by, updated_at = datetime('now')`).run(sid, subjectId, session, term, classId, ca1, ca2, exam, req.staff.id);
    }
  });
  res.json({ ok: true });
});

// ---------- report cards ----------
router.get('/reports', (req, res) => {
  const classId = int(req.query.class_id);
  const session = req.query.session || S.current().session; const term = req.query.term || S.current().term;
  if (!S.canViewReports(req.staff, classId)) return deny(res);
  const subjects = db.prepare('SELECT su.id, su.name FROM class_subjects cs JOIN subjects su ON su.id = cs.subject_id WHERE cs.class_id = ? ORDER BY su.sort').all(classId);
  const students = db.prepare('SELECT id, surname, other_names, admission_no FROM students WHERE class_id = ? AND active = 1 ORDER BY surname, other_names').all(classId)
    .map((s) => {
      const sheet = S.reportSheet(s.id, session, term);
      const rm = db.prepare('SELECT teacher_comment, principal_comment FROM report_remarks WHERE student_id = ? AND academic_session = ? AND term = ?').get(s.id, session, term) || {};
      return { ...s, subjects: sheet && sheet.class_id === classId ? sheet.subjects.length : 0, average: sheet?.average || 0, position: sheet?.position || '-',
        teacher_comment: Boolean(rm.teacher_comment), principal_comment: Boolean(rm.principal_comment) };
    });
  const coverage = subjects.map((su) => ({
    ...su, entered: db.prepare('SELECT COUNT(*) AS n FROM scores WHERE class_id = ? AND subject_id = ? AND academic_session = ? AND term = ? AND exam IS NOT NULL').get(classId, su.id, session, term).n,
  }));
  res.json({
    class_id: classId, class_name: db.prepare('SELECT name FROM classes WHERE id = ?').get(classId)?.name, session, term,
    published: S.isPublished(classId, session, term), students, coverage,
    can_comment: S.canWriteTeacherComment(req.staff, classId), can_publish: S.has(req.staff, 'principal'),
  });
});

router.get('/reports/student/:id', (req, res) => {
  const st = db.prepare('SELECT * FROM students WHERE id = ?').get(int(req.params.id));
  const session = req.query.session || S.current().session; const term = req.query.term || S.current().term;
  const sheet = st && S.reportSheet(st.id, session, term);
  if (!sheet) return bad(res, 'No report for this pupil yet.', 404);
  if (!S.canViewReports(req.staff, sheet.class_id)) return deny(res);
  res.json({ ...sheet, can_comment: S.canWriteTeacherComment(req.staff, sheet.class_id) && !sheet.published, can_principal: S.has(req.staff, 'principal') && !sheet.published });
});

router.put('/reports/student/:id/remarks', (req, res) => {
  const st = db.prepare('SELECT * FROM students WHERE id = ?').get(int(req.params.id));
  if (!st) return bad(res, 'Pupil not found.', 404);
  const { session, term } = req.body;
  if (!validSession(session) || !S.TERMS.includes(term)) return bad(res, 'Choose a valid session and term.');
  const sheet = S.reportSheet(st.id, session, term);
  const classId = sheet ? sheet.class_id : st.class_id;
  if (S.isPublished(classId, session, term)) return bad(res, 'This report card is published. Ask the principal to unpublish it first.');
  const teacherOk = S.canWriteTeacherComment(req.staff, classId);
  const principalOk = S.has(req.staff, 'principal');
  if (!teacherOk && !principalOk) return deny(res);
  const cur = db.prepare('SELECT * FROM report_remarks WHERE student_id = ? AND academic_session = ? AND term = ?').get(st.id, session, term) || {};
  let ratings = cur.ratings || '{}';
  if (teacherOk && req.body.ratings) {
    const allowed = [...S.RATINGS.affective, ...S.RATINGS.psychomotor];
    const clean = {};
    for (const k of allowed) { const v = int(req.body.ratings[k]); if (v >= 1 && v <= 5) clean[k] = v; }
    ratings = JSON.stringify(clean);
  }
  db.prepare(`INSERT INTO report_remarks (student_id, academic_session, term, teacher_comment, principal_comment, ratings) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(student_id, academic_session, term) DO UPDATE SET teacher_comment = excluded.teacher_comment,
    principal_comment = excluded.principal_comment, ratings = excluded.ratings`).run(
    st.id, session, term,
    teacherOk && req.body.teacher_comment !== undefined ? str(req.body.teacher_comment, 500) : (cur.teacher_comment || null),
    principalOk && req.body.principal_comment !== undefined ? str(req.body.principal_comment, 500) : (cur.principal_comment || null),
    ratings);
  res.json({ ok: true });
});

router.post('/reports/publish', need('principal'), (req, res) => {
  const classId = int(req.body.class_id); const { session, term } = req.body;
  const cls = db.prepare('SELECT * FROM classes WHERE id = ?').get(classId);
  if (!cls || !validSession(session) || !S.TERMS.includes(term)) return bad(res, 'Choose a class, session and term.');
  const publish = req.body.published !== false;
  db.prepare(`INSERT INTO report_status (class_id, academic_session, term, published, published_at, published_by) VALUES (?, ?, ?, ?, datetime('now'), ?)
    ON CONFLICT(class_id, academic_session, term) DO UPDATE SET published = excluded.published, published_at = excluded.published_at, published_by = excluded.published_by`)
    .run(classId, session, term, publish ? 1 : 0, req.staff.id);
  let alerts = 0;
  if (publish) {
    const kids = db.prepare('SELECT DISTINCT s.id, s.other_names, s.surname FROM scores sc JOIN students s ON s.id = sc.student_id WHERE sc.class_id = ? AND sc.academic_session = ? AND sc.term = ?')
      .all(classId, session, term);
    const items = [];
    for (const k of kids) {
      for (const pid of parentsOf(k.id)) {
        items.push({ parentId: pid, kind: 'results', title: 'Report card ready', body: `${k.other_names} ${k.surname}'s ${term} report card (${session}) is now available.`, link: `report:${k.id}:${session}:${term}` });
      }
    }
    notify(items); alerts = items.length;
  }
  res.json({ ok: true, published: publish, alerts });
});

// ---------- messages ----------
function visibleThreads(staff) {
  const all = db.prepare(`SELECT t.*, p.name AS parent_name, p.phone AS parent_phone, s.other_names || ' ' || s.surname AS child, c.name AS class_name,
      (SELECT body FROM messages m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1) AS last_body
    FROM threads t JOIN parents p ON p.id = t.parent_id LEFT JOIN students s ON s.id = t.student_id LEFT JOIN classes c ON c.id = t.class_id
    ORDER BY t.last_at DESC, t.id DESC LIMIT 500`).all();
  if (messagesSeeAll(staff)) return all;
  const ids = S.classesFor(staff);
  return all.filter((t) => t.started_by_staff === staff.id || (t.class_id && ids.includes(t.class_id)));
}

router.get('/threads', (req, res) => {
  res.json(visibleThreads(req.staff).map((t) => ({ ...t, parent_phone: S.localPhone(t.parent_phone) })));
});

router.get('/threads/:id', (req, res) => {
  const t = visibleThreads(req.staff).find((x) => x.id === int(req.params.id));
  if (!t) return bad(res, 'Conversation not found.', 404);
  db.prepare('UPDATE threads SET staff_unread = 0 WHERE id = ?').run(t.id);
  const msgs = db.prepare(`SELECT m.id, m.sender_type, m.body, m.created_at, CASE WHEN m.sender_type = 'staff' THEN st.name ELSE p.name END AS sender
    FROM messages m LEFT JOIN staff st ON m.sender_type = 'staff' AND st.id = m.sender_id LEFT JOIN parents p ON m.sender_type = 'parent' AND p.id = m.sender_id
    WHERE m.thread_id = ? ORDER BY m.id`).all(t.id);
  res.json({ ...t, parent_phone: S.localPhone(t.parent_phone), messages: msgs });
});

function staffMessage(threadId, staff, body, subject, childName) {
  db.prepare("INSERT INTO messages (thread_id, sender_type, sender_id, body) VALUES (?, 'staff', ?, ?)").run(threadId, staff.id, body);
  db.prepare("UPDATE threads SET parent_unread = parent_unread + 1, last_at = datetime('now') WHERE id = ?").run(threadId);
  const t = db.prepare('SELECT parent_id FROM threads WHERE id = ?').get(threadId);
  return { parentId: t.parent_id, kind: 'message', title: `Message: ${subject}`, body: `New message from ${getSetting('school_name')}${childName ? ` about ${childName}` : ''}: "${body.slice(0, 140)}${body.length > 140 ? '…' : ''}"`, link: `thread:${threadId}` };
}

router.post('/threads/:id/messages', (req, res) => {
  const t = visibleThreads(req.staff).find((x) => x.id === int(req.params.id));
  if (!t) return bad(res, 'Conversation not found.', 404);
  const body = str(req.body.body, 2000);
  if (!body) return bad(res, 'Type a message first.');
  notify([staffMessage(t.id, req.staff, body, t.subject, t.child)]);
  res.status(201).json({ ok: true });
});

// Compose: to one pupil's parents, a whole class, or every parent
router.post('/messages', (req, res) => {
  const subject = str(req.body.subject, 120); const body = str(req.body.body, 2000);
  if (!subject || !body) return bad(res, 'Add a subject and a message.');
  const ids = S.classesFor(req.staff);
  let targets = []; // [{ parentId, studentId, classId, child }]
  if (req.body.to === 'student') {
    const st = db.prepare('SELECT * FROM students WHERE id = ? AND active = 1').get(int(req.body.student_id));
    if (!st) return bad(res, 'Choose a pupil.');
    if (!messagesSeeAll(req.staff) && !ids.includes(st.class_id)) return deny(res);
    targets = parentsOf(st.id).map((pid) => ({ parentId: pid, studentId: st.id, classId: st.class_id, child: `${st.other_names} ${st.surname}` }));
  } else if (req.body.to === 'class') {
    const classId = int(req.body.class_id);
    if (!messagesSeeAll(req.staff) && !ids.includes(classId)) return deny(res);
    const seen = new Set();
    for (const st of db.prepare('SELECT * FROM students WHERE class_id = ? AND active = 1').all(classId)) {
      for (const pid of parentsOf(st.id)) if (!seen.has(pid)) { seen.add(pid); targets.push({ parentId: pid, studentId: st.id, classId, child: `${st.other_names} ${st.surname}` }); }
    }
  } else if (req.body.to === 'all') {
    if (!messagesSeeAll(req.staff)) return deny(res);
    targets = db.prepare(`SELECT DISTINCT sp.parent_id FROM student_parents sp JOIN students s ON s.id = sp.student_id AND s.active = 1`).all()
      .map((r) => ({ parentId: r.parent_id, studentId: null, classId: null, child: null }));
  } else return bad(res, 'Choose who to send the message to.');
  if (!targets.length) return bad(res, 'No parents are linked to the pupils you chose yet.');
  const alerts = tx(() => targets.map((t) => {
    const id = Number(db.prepare(`INSERT INTO threads (parent_id, student_id, class_id, subject, started_by, started_by_staff) VALUES (?, ?, ?, ?, 'staff', ?)`)
      .run(t.parentId, t.studentId, t.classId, subject, req.staff.id).lastInsertRowid);
    return staffMessage(id, req.staff, body, subject, req.body.to === 'class' ? null : t.child);
  }));
  notify(alerts);
  res.status(201).json({ sent: targets.length });
});

// ---------- settings ----------
const SETTING_KEYS = ['school_name', 'school_motto', 'school_address', 'school_phones', 'school_email', 'school_whatsapp', 'principal_name', 'principal_title', 'whatsapp_alerts'];

router.get('/settings', (req, res) => {
  const out = Object.fromEntries(SETTING_KEYS.map((k) => [k, getSetting(k, '')]));
  const { session, term } = S.current();
  res.json({ ...out, current_session: session, current_term: term, term_dates: S.termDates(session, term), has_signature: Boolean(getSetting('signature_file')), whatsapp_connected: whatsappEnabled() });
});

router.put('/settings', need('admin'), (req, res) => {
  const b = req.body;
  if (b.current_session !== undefined && !validSession(b.current_session)) return bad(res, 'Session must look like 2026/2027.');
  if (b.current_term !== undefined && !S.TERMS.includes(b.current_term)) return bad(res, 'Choose a term.');
  if (b.school_email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.school_email)) return bad(res, 'Enter a valid email address.');
  if (b.school_whatsapp) { const w = S.normalizePhone(b.school_whatsapp); if (!w) return bad(res, 'Enter a valid WhatsApp number.'); b.school_whatsapp = w; }
  const dates = b.term_dates || {};
  for (const k of ['start', 'end', 'next_begins']) if (dates[k] && !isDate(dates[k])) return bad(res, 'Enter term dates as YYYY-MM-DD.');
  if (dates.start && dates.end && dates.start > dates.end) return bad(res, 'The term must end after it starts.');
  for (const k of SETTING_KEYS) if (b[k] !== undefined) setSetting(k, k === 'whatsapp_alerts' ? (b[k] ? '1' : '0') : str(b[k], 300));
  if (b.current_session !== undefined) setSetting('current_session', b.current_session);
  if (b.current_term !== undefined) setSetting('current_term', b.current_term);
  if (b.term_dates) {
    const { session, term } = S.current();
    setSetting(`term_dates:${session}:${term}`, JSON.stringify({ start: dates.start || '', end: dates.end || '', next_begins: dates.next_begins || '' }));
  }
  res.json({ ok: true });
});

const sigUpload = multer({
  storage: multer.diskStorage({ destination: UPLOADS, filename: (req, f, cb) => cb(null, `signature-${crypto.randomBytes(8).toString('hex')}${path.extname(f.originalname).toLowerCase()}`) }),
  limits: { fileSize: 1024 * 1024 },
  fileFilter: (req, f, cb) => (['image/png', 'image/jpeg'].includes(f.mimetype) && /\.(png|jpe?g)$/i.test(f.originalname) ? cb(null, true) : cb(new Error('Upload a PNG or JPG image.'))),
});

router.post('/signature', need('principal'), (req, res) => {
  sigUpload.single('signature')(req, res, (err) => {
    if (err) return bad(res, err.code === 'LIMIT_FILE_SIZE' ? 'The image must be 1 MB or smaller.' : err.message);
    if (!req.file) return bad(res, 'Choose an image of the signature.');
    const old = getSetting('signature_file');
    if (old) fs.unlink(path.join(UPLOADS, old), () => {});
    setSetting('signature_file', req.file.filename);
    res.json({ ok: true });
  });
});

router.delete('/signature', need('principal'), (req, res) => {
  const old = getSetting('signature_file');
  if (old) fs.unlink(path.join(UPLOADS, old), () => {});
  setSetting('signature_file', '');
  res.json({ ok: true });
});

router.get('/whatsapp-log', need('admin'), (req, res) => {
  res.json(db.prepare('SELECT id, phone, text, status, error, created_at FROM whatsapp_log ORDER BY id DESC LIMIT 100').all().map((r) => ({ ...r, phone: S.localPhone(r.phone) })));
});

router.get('/backup', need('admin'), (req, res) => {
  const file = path.join(os.tmpdir(), `achievers-backup-${process.pid}-${Date.now()}.db`);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  res.download(file, `achievers-backup-${new Date().toISOString().slice(0, 10)}.db`, () => fs.unlink(file, () => {}));
});

module.exports = router;
