// First-start setup. Real school details, classes and subjects always; made-up sample records only outside production.
const { db, ready, hashPassword, getSetting, setSetting, tx } = require('./db');
const S = require('./lib/school');

const PRODUCTION = process.env.NODE_ENV === 'production';
const ADMIN_USER = (process.env.ADMIN_USERNAME || 'admin').toLowerCase();
const ADMIN_PASS = process.env.ADMIN_PASSWORD || (PRODUCTION ? '' : 'Achievers@2026');
const WITH_SAMPLES = process.env.SEED_SAMPLE_DATA ? process.env.SEED_SAMPLE_DATA === '1' : !PRODUCTION;
const count = async (t) => (await db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get()).n;

const SCHOOL = {
  school_name: 'Achievers College',
  school_motto: 'The sky is the starting point.',
  school_address: '11, Joseph Ajayi, Morogbo, Lagos.',
  school_phones: '08108280481, 08067348122',
  school_email: 'achievers62@gmail.com',
  school_whatsapp: '2348108280481',
  principal_name: 'Odunski Babalola',
  principal_title: 'Principal',
  current_session: '2026/2027',
  current_term: 'First Term',
  whatsapp_alerts: '1',
};

async function seed({ quiet = true } = {}) {
  await ready();
  const log = (...a) => { if (!quiet) console.log(...a); };
  await tx(async () => {
    for (const [k, v] of Object.entries(SCHOOL)) if ((await getSetting(k)) === null) await setSetting(k, v);

    if ((await count('staff')) === 0) {
      if (!ADMIN_PASS) throw new Error('No administrator exists yet. Set ADMIN_PASSWORD (at least 10 characters) for the first start.');
      if (PRODUCTION && ADMIN_PASS.length < 10) throw new Error('ADMIN_PASSWORD must be at least 10 characters.');
      await db.prepare('INSERT INTO staff (name, username, roles, password_hash, must_change) VALUES (?, ?, ?, ?, ?)')
        .run('School Administrator', ADMIN_USER, 'admin', hashPassword(ADMIN_PASS), PRODUCTION ? 0 : 1);
      log(`Created administrator: ${ADMIN_USER}`);
    }

    if ((await count('classes')) === 0) {
      const insC = db.prepare('INSERT INTO classes (name, level, sort) VALUES (?, ?, ?)');
      for (const [i, [name, level]] of S.DEFAULT_CLASSES.entries()) await insC.run(name, level, i + 1);
      const insS = db.prepare('INSERT INTO subjects (name, level, sort) VALUES (?, ?, ?)');
      for (const [level, list] of Object.entries(S.DEFAULT_SUBJECTS)) for (const [i, name] of list.entries()) await insS.run(name, level, i + 1);
      await db.prepare('INSERT INTO class_subjects (class_id, subject_id) SELECT c.id, s.id FROM classes c JOIN subjects s ON s.level = c.level').run();
      log('Created classes and subjects');
    }

    if (WITH_SAMPLES && (await count('students')) === 0) await sampleData();
  });
}

// ---------- development sample data (made-up people) ----------
async function sampleData() {
  await setSetting('term_dates:2026/2027:First Term', JSON.stringify({ start: '2026-09-14', end: '2026-12-18', next_begins: '2027-01-11' }));
  const cls = async (name) => (await db.prepare('SELECT id FROM classes WHERE name = ?').get(name)).id;
  const subjIds = Object.fromEntries((await db.prepare('SELECT id, name, level FROM subjects').all()).map((s) => [`${s.level}:${s.name}`, s.id]));
  const insStaff = db.prepare('INSERT INTO staff (name, username, phone, roles, password_hash, must_change) VALUES (?, ?, ?, ?, ?, 0)');
  const staff = {};
  const teacherHash = hashPassword('Teacher@2026');
  for (const [key, name, username, roles] of [
    ['principal', 'Odunski Babalola', 'principal', 'principal'],
    ['exams', 'Mrs Bola Adeyemi', 'exams', 'exams_officer'],
    ['p6', 'Mrs Grace Okon', 'gokon', 'class_teacher,subject_teacher'],
    ['jss2', 'Mr Femi Ojo', 'fojo', 'class_teacher,subject_teacher'],
    ['maths', 'Mr Ibrahim Musa', 'imusa', 'subject_teacher'],
    ['desk', 'Miss Joy Eze', 'frontdesk', 'front_desk'],
  ]) staff[key] = Number((await insStaff.run(name, username, '', roles, teacherHash)).lastInsertRowid);

  const p6 = await cls('Primary 6'); const jss2 = await cls('JSS 2');
  await db.prepare('UPDATE classes SET class_teacher_id = ? WHERE id = ?').run(staff.p6, p6);
  await db.prepare('UPDATE classes SET class_teacher_id = ? WHERE id = ?').run(staff.jss2, jss2);
  await db.prepare('UPDATE class_subjects SET teacher_id = ? WHERE class_id = ?').run(staff.p6, p6);
  await db.prepare('UPDATE class_subjects SET teacher_id = ? WHERE class_id = ?').run(staff.jss2, jss2);
  await db.prepare('UPDATE class_subjects SET teacher_id = ? WHERE class_id IN (?, ?) AND subject_id IN (SELECT id FROM subjects WHERE name = ?)').run(staff.maths, p6, jss2, 'Mathematics');

  const insP = db.prepare('INSERT INTO parents (name, phone, email, password_hash, must_change) VALUES (?, ?, ?, ?, 0)');
  const parentHash = hashPassword('Parent@2026');
  const parents = {
    adebayo: Number((await insP.run('Mrs Funke Adebayo', '2348030000001', 'funke@example.com', parentHash)).lastInsertRowid),
    nwosu: Number((await insP.run('Mr Chidi Nwosu', '2348030000002', '', parentHash)).lastInsertRowid),
  };
  const insSt = db.prepare('INSERT INTO students (admission_no, surname, other_names, gender, dob, class_id) VALUES (?, ?, ?, ?, ?, ?)');
  const link = db.prepare('INSERT INTO student_parents (student_id, parent_id) VALUES (?, ?)');
  const kids = [
    ['ACH/2021/014', 'Adebayo', 'Tolu Grace', 'Female', '2015-04-12', p6, 'adebayo'],
    ['ACH/2019/031', 'Adebayo', 'Kunle David', 'Male', '2013-02-03', jss2, 'adebayo'],
    ['ACH/2021/022', 'Nwosu', 'Ada Chioma', 'Female', '2015-08-21', p6, 'nwosu'],
    ['ACH/2021/027', 'Bello', 'Musa Ahmed', 'Male', '2015-01-30', p6, null],
    ['ACH/2021/030', 'Okafor', 'Ifeoma Joy', 'Female', '2014-11-09', p6, null],
    ['ACH/2019/040', 'Lawal', 'Seun Peter', 'Male', '2013-06-15', jss2, null],
    ['ACH/2019/044', 'Eze', 'Ngozi Blessing', 'Female', '2013-09-27', jss2, null],
  ];
  const ids = {};
  for (const [adm, sur, other, g, dob, c, par] of kids) {
    const id = Number((await insSt.run(adm, sur, other, g, dob, c)).lastInsertRowid);
    ids[adm] = id;
    if (par) await link.run(id, parents[par]);
  }

  // attendance for school days so far this term (weekdays from 14 Sep to 27 Nov 2026), inserted in one statement
  const pattern = ['present', 'present', 'present', 'present', 'present', 'present', 'present', 'present', 'late', 'present', 'present', 'absent', 'present', 'present', 'sick', 'present', 'excused'];
  const att = []; let k = 0;
  for (let d = new Date('2026-09-14T12:00:00Z'); d <= new Date('2026-11-27T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) {
    if ([0, 6].includes(d.getUTCDay())) continue;
    const date = d.toISOString().slice(0, 10);
    for (const [adm, , , , , c] of kids) att.push([ids[adm], date, c, pattern[(k++ * 7 + adm.length) % pattern.length], c === p6 ? staff.p6 : staff.jss2]);
  }
  await db.prepare(`INSERT INTO attendance (student_id, date, class_id, status, marked_by) VALUES ${att.map(() => '(?, ?, ?, ?, ?)').join(', ')}`).run(...att.flat());

  // scores (First Term 2026/2027) for Primary 6 and JSS 2
  const p6Subjects = ['English Language', 'Mathematics', 'Basic Science', 'Basic Technology', 'Social Studies', 'Civic Education', 'Computer Studies', 'Cultural and Creative Arts', 'Christian Religious Studies', 'Yoruba', 'Verbal Reasoning', 'Quantitative Reasoning'];
  const jssSubjects = ['English Language', 'Mathematics', 'Basic Science', 'Basic Technology', 'Business Studies', 'Social Studies', 'Civic Education', 'Computer Studies', 'Agricultural Science', 'Christian Religious Studies', 'Yoruba', 'French'];
  let seedN = 3;
  const rnd = (lo, hi) => { seedN = (seedN * 9301 + 49297) % 233280; return lo + Math.floor((seedN / 233280) * (hi - lo + 1)); };
  const sc = [];
  for (const [adm, , , , , c] of kids) {
    const isP6 = c === p6;
    const strength = { 'ACH/2021/014': 6, 'ACH/2021/022': 3, 'ACH/2019/031': 4 }[adm] || 0;
    for (const s of (isP6 ? p6Subjects : jssSubjects)) {
      sc.push([ids[adm], subjIds[`${isP6 ? 'primary' : 'junior'}:${s}`], '2026/2027', 'First Term', c,
        Math.min(20, rnd(11, 17) + Math.ceil(strength / 2)), Math.min(20, rnd(10, 17) + Math.ceil(strength / 2)), Math.min(60, rnd(30, 50) + strength), isP6 ? staff.p6 : staff.jss2]);
    }
  }
  await db.prepare(`INSERT INTO scores (student_id, subject_id, academic_session, term, class_id, ca1, ca2, exam, updated_by) VALUES ${sc.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')}`).run(...sc.flat());

  const ratings = JSON.stringify({ Punctuality: 5, Neatness: 4, Politeness: 5, Honesty: 5, Attentiveness: 4, 'Relationship with others': 5, 'Self-control': 4, Handwriting: 4, 'Sports and games': 3, 'Drawing and painting': 4, 'Musical skills': 3, 'Handling of tools': 4 });
  const insR = db.prepare('INSERT INTO report_remarks (student_id, academic_session, term, teacher_comment, principal_comment, ratings) VALUES (?, ?, ?, ?, ?, ?)');
  await insR.run(ids['ACH/2021/014'], '2026/2027', 'First Term', 'Tolu is hardworking and helpful in class. She should keep reading every day.', 'An excellent result. Keep soaring!', ratings);
  await insR.run(ids['ACH/2021/022'], '2026/2027', 'First Term', 'Ada has improved a lot this term, especially in Mathematics.', 'Good work. Aim higher next term.', ratings);
  await db.prepare("INSERT INTO report_status (class_id, academic_session, term, published, published_at, published_by) VALUES (?, '2026/2027', 'First Term', 1, datetime('now'), ?)").run(p6, staff.principal);

  // a message thread and a notification
  const t = Number((await db.prepare(`INSERT INTO threads (parent_id, student_id, class_id, subject, started_by, started_by_staff, parent_unread)
    VALUES (?, ?, ?, ?, 'staff', ?, 1)`).run(parents.adebayo, ids['ACH/2021/014'], p6, 'Mid-term break', staff.p6)).lastInsertRowid);
  await db.prepare("INSERT INTO messages (thread_id, sender_type, sender_id, body) VALUES (?, 'staff', ?, ?)")
    .run(t, staff.p6, 'Good afternoon Ma. School closes for mid-term break on Friday, 30 October and resumes on Monday, 2 November. Thank you.');
  await db.prepare('INSERT INTO notifications (parent_id, kind, title, body) VALUES (?, ?, ?, ?)')
    .run(parents.adebayo, 'results', 'Report card ready', "Tolu Grace Adebayo's First Term report card is now available.");
}

module.exports = { seed, PRODUCTION, ADMIN_USER, SCHOOL };
if (require.main === module) seed({ quiet: false }).then(() => require('./db').close()).catch((e) => { console.error(e.message); process.exit(1); });
