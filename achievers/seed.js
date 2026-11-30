// First-start setup. Real school details, classes and subjects always; made-up sample records only outside production.
const { db, hashPassword, getSetting, setSetting, tx } = require('./db');
const S = require('./lib/school');

const PRODUCTION = process.env.NODE_ENV === 'production';
const ADMIN_USER = (process.env.ADMIN_USERNAME || 'admin').toLowerCase();
const ADMIN_PASS = process.env.ADMIN_PASSWORD || (PRODUCTION ? '' : 'Achievers@2026');
const WITH_SAMPLES = process.env.SEED_SAMPLE_DATA ? process.env.SEED_SAMPLE_DATA === '1' : !PRODUCTION;
const count = (t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;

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

function seed({ quiet = true } = {}) {
  const log = (...a) => { if (!quiet) console.log(...a); };
  tx(() => {
    for (const [k, v] of Object.entries(SCHOOL)) if (getSetting(k) === null) setSetting(k, v);

    if (count('staff') === 0) {
      if (!ADMIN_PASS) throw new Error('No administrator exists yet. Set ADMIN_PASSWORD (at least 10 characters) for the first start.');
      if (PRODUCTION && ADMIN_PASS.length < 10) throw new Error('ADMIN_PASSWORD must be at least 10 characters.');
      db.prepare('INSERT INTO staff (name, username, roles, password_hash, must_change) VALUES (?, ?, ?, ?, ?)')
        .run('School Administrator', ADMIN_USER, 'admin', hashPassword(ADMIN_PASS), PRODUCTION ? 0 : 1);
      log(`Created administrator: ${ADMIN_USER}`);
    }

    if (count('classes') === 0) {
      const insC = db.prepare('INSERT INTO classes (name, level, sort) VALUES (?, ?, ?)');
      S.DEFAULT_CLASSES.forEach(([name, level], i) => insC.run(name, level, i + 1));
      const insS = db.prepare('INSERT INTO subjects (name, level, sort) VALUES (?, ?, ?)');
      for (const [level, list] of Object.entries(S.DEFAULT_SUBJECTS)) list.forEach((name, i) => insS.run(name, level, i + 1));
      db.prepare('INSERT INTO class_subjects (class_id, subject_id) SELECT c.id, s.id FROM classes c JOIN subjects s ON s.level = c.level').run();
      log('Created classes and subjects');
    }

    if (WITH_SAMPLES && count('students') === 0) sampleData();
  });
}

// ---------- development sample data (made-up people) ----------
function sampleData() {
  setSetting('term_dates:2026/2027:First Term', JSON.stringify({ start: '2026-09-14', end: '2026-12-18', next_begins: '2027-01-11' }));
  const cls = (name) => db.prepare('SELECT id FROM classes WHERE name = ?').get(name).id;
  const subj = (name, level) => db.prepare('SELECT id FROM subjects WHERE name = ? AND level = ?').get(name, level).id;
  const insStaff = db.prepare('INSERT INTO staff (name, username, phone, roles, password_hash, must_change) VALUES (?, ?, ?, ?, ?, 0)');
  const staff = {};
  for (const [key, name, username, roles] of [
    ['principal', 'Odunski Babalola', 'principal', 'principal'],
    ['exams', 'Mrs Bola Adeyemi', 'exams', 'exams_officer'],
    ['p6', 'Mrs Grace Okon', 'gokon', 'class_teacher,subject_teacher'],
    ['jss2', 'Mr Femi Ojo', 'fojo', 'class_teacher,subject_teacher'],
    ['maths', 'Mr Ibrahim Musa', 'imusa', 'subject_teacher'],
    ['desk', 'Miss Joy Eze', 'frontdesk', 'front_desk'],
  ]) staff[key] = Number(insStaff.run(name, username, '', roles, hashPassword('Teacher@2026')).lastInsertRowid);

  const p6 = cls('Primary 6'); const jss2 = cls('JSS 2');
  db.prepare('UPDATE classes SET class_teacher_id = ? WHERE id = ?').run(staff.p6, p6);
  db.prepare('UPDATE classes SET class_teacher_id = ? WHERE id = ?').run(staff.jss2, jss2);
  db.prepare('UPDATE class_subjects SET teacher_id = ? WHERE class_id = ?').run(staff.p6, p6);
  db.prepare('UPDATE class_subjects SET teacher_id = ? WHERE class_id = ?').run(staff.jss2, jss2);
  db.prepare('UPDATE class_subjects SET teacher_id = ? WHERE class_id IN (?, ?) AND subject_id IN (SELECT id FROM subjects WHERE name = ?)').run(staff.maths, p6, jss2, 'Mathematics');

  const insP = db.prepare('INSERT INTO parents (name, phone, email, password_hash, must_change) VALUES (?, ?, ?, ?, 0)');
  const parents = {
    adebayo: Number(insP.run('Mrs Funke Adebayo', '2348030000001', 'funke@example.com', hashPassword('Parent@2026')).lastInsertRowid),
    nwosu: Number(insP.run('Mr Chidi Nwosu', '2348030000002', '', hashPassword('Parent@2026')).lastInsertRowid),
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
    const id = Number(insSt.run(adm, sur, other, g, dob, c).lastInsertRowid);
    ids[adm] = id;
    if (par) link.run(id, parents[par]);
  }

  // attendance for school days so far this term (weekdays from 14 Sep to 27 Nov 2026)
  const insA = db.prepare('INSERT INTO attendance (student_id, date, class_id, status, marked_by) VALUES (?, ?, ?, ?, ?)');
  const pattern = ['present', 'present', 'present', 'present', 'present', 'present', 'present', 'present', 'late', 'present', 'present', 'absent', 'present', 'present', 'sick', 'present', 'excused'];
  let k = 0;
  for (let d = new Date('2026-09-14T12:00:00Z'); d <= new Date('2026-11-27T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) {
    if ([0, 6].includes(d.getUTCDay())) continue;
    const date = d.toISOString().slice(0, 10);
    for (const [adm, , , , , c] of kids) insA.run(ids[adm], date, c, pattern[(k++ * 7 + adm.length) % pattern.length], c === p6 ? staff.p6 : staff.jss2);
  }

  // scores (First Term 2026/2027) for Primary 6 and JSS 2
  const insSc = db.prepare('INSERT INTO scores (student_id, subject_id, academic_session, term, class_id, ca1, ca2, exam, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const p6Subjects = ['English Language', 'Mathematics', 'Basic Science', 'Basic Technology', 'Social Studies', 'Civic Education', 'Computer Studies', 'Cultural and Creative Arts', 'Christian Religious Studies', 'Yoruba', 'Verbal Reasoning', 'Quantitative Reasoning'];
  const jssSubjects = ['English Language', 'Mathematics', 'Basic Science', 'Basic Technology', 'Business Studies', 'Social Studies', 'Civic Education', 'Computer Studies', 'Agricultural Science', 'Christian Religious Studies', 'Yoruba', 'French'];
  let seedN = 3;
  const rnd = (lo, hi) => { seedN = (seedN * 9301 + 49297) % 233280; return lo + Math.floor((seedN / 233280) * (hi - lo + 1)); };
  for (const [adm, , , , , c] of kids) {
    const isP6 = c === p6;
    const strength = { 'ACH/2021/014': 6, 'ACH/2021/022': 3, 'ACH/2019/031': 4 }[adm] || 0;
    for (const s of (isP6 ? p6Subjects : jssSubjects)) {
      insSc.run(ids[adm], subj(s, isP6 ? 'primary' : 'junior'), '2026/2027', 'First Term', c,
        Math.min(20, rnd(11, 17) + Math.ceil(strength / 2)), Math.min(20, rnd(10, 17) + Math.ceil(strength / 2)), Math.min(60, rnd(30, 50) + strength), isP6 ? staff.p6 : staff.jss2);
    }
  }
  const ratings = JSON.stringify({ Punctuality: 5, Neatness: 4, Politeness: 5, Honesty: 5, Attentiveness: 4, 'Relationship with others': 5, 'Self-control': 4, Handwriting: 4, 'Sports and games': 3, 'Drawing and painting': 4, 'Musical skills': 3, 'Handling of tools': 4 });
  const insR = db.prepare('INSERT INTO report_remarks (student_id, academic_session, term, teacher_comment, principal_comment, ratings) VALUES (?, ?, ?, ?, ?, ?)');
  insR.run(ids['ACH/2021/014'], '2026/2027', 'First Term', 'Tolu is hardworking and helpful in class. She should keep reading every day.', 'An excellent result. Keep soaring!', ratings);
  insR.run(ids['ACH/2021/022'], '2026/2027', 'First Term', 'Ada has improved a lot this term, especially in Mathematics.', 'Good work. Aim higher next term.', ratings);
  db.prepare("INSERT INTO report_status (class_id, academic_session, term, published, published_at, published_by) VALUES (?, '2026/2027', 'First Term', 1, datetime('now'), ?)").run(p6, staff.principal);

  // a message thread and some notifications
  const t = Number(db.prepare(`INSERT INTO threads (parent_id, student_id, class_id, subject, started_by, started_by_staff, parent_unread)
    VALUES (?, ?, ?, ?, 'staff', ?, 1)`).run(parents.adebayo, ids['ACH/2021/014'], p6, 'Mid-term break', staff.p6).lastInsertRowid);
  db.prepare("INSERT INTO messages (thread_id, sender_type, sender_id, body) VALUES (?, 'staff', ?, ?)")
    .run(t, staff.p6, 'Good afternoon Ma. School closes for mid-term break on Friday, 30 October and resumes on Monday, 2 November. Thank you.');
  db.prepare('INSERT INTO notifications (parent_id, kind, title, body) VALUES (?, ?, ?, ?)')
    .run(parents.adebayo, 'results', 'Report card ready', "Tolu Grace Adebayo's First Term report card is now available.");
}

module.exports = { seed, PRODUCTION, ADMIN_USER };
if (require.main === module) seed({ quiet: false });
