// Seeds the database with the admin account, fees, news and test records.
// Runs automatically on first start; safe to run again (only fills empty tables).
const { db, hashPassword, setSetting, getSetting, tx } = require('./db');

const PRODUCTION = process.env.NODE_ENV === 'production';
const DEFAULT_ADMIN_USER = (process.env.ADMIN_USERNAME || 'admin').toLowerCase();
const DEFAULT_ADMIN_PASS = process.env.ADMIN_PASSWORD || (PRODUCTION ? '' : 'Oakridge@2026');
// Sample records (test student, applications, PIN, news) are for development only.
const WITH_SAMPLES = process.env.SEED_SAMPLE_DATA ? process.env.SEED_SAMPLE_DATA === '1' : !PRODUCTION;

const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;

function seed({ quiet = false } = {}) {
  const log = (...a) => { if (!quiet) console.log(...a); };

  tx(() => {
    if (!getSetting('current_session')) setSetting('current_session', '2026/2027');
    if (!getSetting('current_term')) setSetting('current_term', 'First Term');
    if (!getSetting('admissions_open')) setSetting('admissions_open', '1');
    for (const [k, v] of Object.entries({ school_address: 'Lagos, Nigeria', school_phone: '', school_email: '', school_whatsapp: '' })) {
      if (getSetting(k) === null) setSetting(k, v);
    }

    if (count('admins') === 0) {
      if (!DEFAULT_ADMIN_PASS) {
        throw new Error('No administrator exists yet. Set ADMIN_PASSWORD (at least 10 characters) for the first start in production.');
      }
      if (PRODUCTION && DEFAULT_ADMIN_PASS.length < 10) throw new Error('ADMIN_PASSWORD must be at least 10 characters.');
      db.prepare('INSERT INTO admins (username, name, password_hash, must_change) VALUES (?, ?, ?, ?)')
        .run(DEFAULT_ADMIN_USER, 'School Administrator', hashPassword(DEFAULT_ADMIN_PASS), process.env.ADMIN_PASSWORD ? 0 : 1);
      log(`Created admin account: ${DEFAULT_ADMIN_USER}`);
    }

    if (count('fee_items') === 0) {
      const ins = db.prepare('INSERT INTO fee_items (name, amount, boarding_only, sort) VALUES (?, ?, ?, ?)');
      ins.run('Tuition Fee', 250000, 0, 1);
      ins.run('Development Levy', 35000, 0, 2);
      ins.run('ICT & Laboratory Fee', 20000, 0, 3);
      ins.run('Boarding Fee', 120000, 1, 4);
      log('Seeded fee items');
    }

    if (!WITH_SAMPLES) return;

    if (count('news') === 0) {
      const ins = db.prepare('INSERT INTO news (title, body, published_on) VALUES (?, ?, ?)');
      ins.run('STEM Robotics Fair Winners',
        'Our SS 2 students clinched 1st place at the Lagos Regional Tech Challenge. Congratulations to the team and their coaches!',
        '2026-01-28');
      ins.run('Term 2 Inter-House Sports Competition',
        'The Inter-House Sports Competition is scheduled for February 20, 2026. Parents can download passes via the portal.',
        '2026-02-02');
      ins.run('2026/2027 Entrance Examination Dates Released',
        'First batch screening holds Saturday, March 14, 2026, at the Main Auditorium. Applicants should arrive by 8:00 AM with their application slip.',
        '2026-02-10');
      log('Seeded news');
    }

    if (count('students') === 0) {
      const info = db.prepare('INSERT INTO students (student_id, full_name, class_name, boarding, password_hash) VALUES (?, ?, ?, ?, ?)')
        .run('OAK/24/0108', 'Chinedu Okafor', 'SS 2A', 0, hashPassword('student123'));
      const sid = Number(info.lastInsertRowid);

      const scores = [
        ['English Language', 32, 51], ['Mathematics', 35, 54], ['Physics', 30, 48],
        ['Chemistry', 28, 45], ['Biology', 33, 50], ['Further Mathematics', 31, 47],
        ['Technical Drawing', 27, 44], ['Civic Education', 36, 55], ['Economics', 29, 46],
      ];
      const insR = db.prepare('INSERT INTO results (student_id, term, academic_session, subject, ca, exam) VALUES (?, ?, ?, ?, ?, ?)');
      for (const [subj, ca, exam] of scores) insR.run(sid, 'First Term', '2026/2027', subj, ca, exam);
      db.prepare('INSERT INTO result_meta (student_id, term, academic_session, attendance, teacher_comment, principal_comment) VALUES (?, ?, ?, ?, ?, ?)')
        .run(sid, 'First Term', '2026/2027', '112 / 118', 'Chinedu is diligent and shows great promise in the sciences.', 'An excellent result. Keep it up!');
      db.prepare('INSERT INTO result_pins (pin, term, academic_session, max_uses) VALUES (?, ?, ?, ?)')
        .run('8849-2019-4432', 'First Term', '2026/2027', 5);
      log('Seeded test student OAK/24/0108 with results and PIN');
    }

    if (count('applications') === 0) {
      const ins = db.prepare(`INSERT INTO applications (app_no, full_name, dob, gender, nationality, state_of_origin, class_applying,
        academic_session, previous_school, parent_name, parent_phone, parent_email, home_address, status, exam_date)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      ins.run('OAK-2026-0041', 'Amaka Eze', '2014-05-12', 'Female', 'Nigerian', 'Anambra', 'JSS 1', '2026/2027',
        'Bright Stars Primary School', 'Ngozi Eze', '+2348030000000', 'parent@example.com', '12 Admiralty Way, Lekki, Lagos',
        'Invited for Exam', '2026-03-14');
      ins.run('OAK-2026-0042', 'Tunde Bakare', '2011-09-03', 'Male', 'Nigerian', 'Oyo', 'SS 1', '2026/2027',
        'Unity College Ikeja', 'Kunle Bakare', '+2348050000000', 'guardian@example.com', '5 Allen Avenue, Ikeja, Lagos',
        'Admitted', null);
      log('Seeded sample applications OAK-2026-0041 and OAK-2026-0042');
    }
  });
}

module.exports = { seed, DEFAULT_ADMIN_USER, PRODUCTION };

if (require.main === module) seed();
