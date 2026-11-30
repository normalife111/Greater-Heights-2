// School rules: classes, subjects, grading, report cards, attendance, permissions.
const crypto = require('crypto');
const { db, getSetting } = require('../db');

const TERMS = ['First Term', 'Second Term', 'Third Term'];
const LEVELS = { primary: 'Primary', junior: 'Junior Secondary', senior: 'Senior Secondary' };
const ATTENDANCE = ['present', 'late', 'absent', 'excused', 'sick'];
const ROLES = {
  admin: 'Administrator',
  principal: 'Principal / Head teacher',
  exams_officer: 'Exams officer',
  class_teacher: 'Class teacher',
  subject_teacher: 'Subject teacher',
  front_desk: 'Front desk',
};
// Standard Nigerian score breakdown
const MAX = { ca1: 20, ca2: 20, exam: 60 };

const DEFAULT_CLASSES = [
  ...[1, 2, 3, 4, 5, 6].map((n) => [`Primary ${n}`, 'primary']),
  ...[1, 2, 3].map((n) => [`JSS ${n}`, 'junior']),
  ...[1, 2, 3].map((n) => [`SS ${n}`, 'senior']),
];

const DEFAULT_SUBJECTS = {
  primary: ['English Language', 'Mathematics', 'Basic Science', 'Basic Technology', 'Physical and Health Education',
    'Computer Studies', 'Social Studies', 'Civic Education', 'Security Education', 'Cultural and Creative Arts',
    'Agricultural Science', 'Home Economics', 'Christian Religious Studies', 'Islamic Studies', 'Yoruba', 'French',
    'Verbal Reasoning', 'Quantitative Reasoning'],
  junior: ['English Language', 'Mathematics', 'Basic Science', 'Basic Technology', 'Physical and Health Education',
    'Computer Studies', 'Social Studies', 'Civic Education', 'Security Education', 'Business Studies',
    'Cultural and Creative Arts', 'Agricultural Science', 'Home Economics', 'Christian Religious Studies',
    'Islamic Studies', 'Yoruba', 'French', 'History'],
  senior: ['English Language', 'Mathematics', 'Civic Education', 'Biology', 'Chemistry', 'Physics',
    'Further Mathematics', 'Agricultural Science', 'Economics', 'Government', 'Literature in English',
    'Christian Religious Studies', 'Islamic Studies', 'Financial Accounting', 'Commerce', 'Geography',
    'Data Processing', 'Technical Drawing', 'Yoruba', 'French'],
};

const RATINGS = {
  affective: ['Punctuality', 'Neatness', 'Politeness', 'Honesty', 'Attentiveness', 'Relationship with others', 'Self-control'],
  psychomotor: ['Handwriting', 'Sports and games', 'Drawing and painting', 'Musical skills', 'Handling of tools'],
};
const RATING_SCALE = { 5: 'Excellent', 4: 'Very good', 3: 'Good', 2: 'Fair', 1: 'Poor' };

// Primary and junior secondary: A–F. Senior secondary: WAEC A1–F9.
function grade(total, level) {
  if (level === 'senior') {
    const bands = [[75, 'A1', 'Excellent'], [70, 'B2', 'Very good'], [65, 'B3', 'Good'], [60, 'C4', 'Credit'],
      [55, 'C5', 'Credit'], [50, 'C6', 'Credit'], [45, 'D7', 'Pass'], [40, 'E8', 'Pass'], [0, 'F9', 'Fail']];
    const b = bands.find(([min]) => total >= min);
    return { grade: b[1], remark: b[2] };
  }
  const bands = [[70, 'A', 'Excellent'], [60, 'B', 'Very good'], [50, 'C', 'Good'], [45, 'D', 'Fair'], [40, 'E', 'Pass'], [0, 'F', 'Fail']];
  const b = bands.find(([min]) => total >= min);
  return { grade: b[1], remark: b[2] };
}

function gradeScale(level) {
  return level === 'senior'
    ? '75–100 A1 · 70–74 B2 · 65–69 B3 · 60–64 C4 · 55–59 C5 · 50–54 C6 · 45–49 D7 · 40–44 E8 · 0–39 F9'
    : '70–100 A · 60–69 B · 50–59 C · 45–49 D · 40–44 E · 0–39 F';
}

const ordinal = (n) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };

// Nigerian phone numbers are stored as 234XXXXXXXXXX; people may type 080..., +234..., 234...
function normalizePhone(input) {
  let d = String(input || '').replace(/\D/g, '');
  if (d.startsWith('234')) d = d.slice(3);
  if (d.startsWith('0')) d = d.slice(1);
  if (!/^[789]\d{9}$/.test(d)) return null;
  return '234' + d;
}
const localPhone = (p) => (p && p.startsWith('234') ? '0' + p.slice(3) : p || '');

function current() {
  return { session: getSetting('current_session'), term: getSetting('current_term') };
}

function termDates(session, term) {
  try { return JSON.parse(getSetting(`term_dates:${session}:${term}`, '{}')); } catch (e) { return {}; }
}

const tempPassword = () => {
  const words = ['sky', 'star', 'rise', 'soar', 'peak', 'gold', 'blue', 'lion'];
  return words[crypto.randomInt(words.length)] + crypto.randomInt(1000, 9999) + words[crypto.randomInt(words.length)];
};

// ---------- permissions ----------
const isAdmin = (s) => s.roles.includes('admin');
const has = (s, ...roles) => isAdmin(s) || roles.some((r) => s.roles.includes(r));
const seesAllClasses = (s) => has(s, 'principal', 'exams_officer', 'front_desk');

function classTeacherOf(staff) {
  return db.prepare('SELECT id FROM classes WHERE class_teacher_id = ?').all(staff.id).map((r) => r.id);
}
function subjectClassesOf(staff) {
  return [...new Set(db.prepare('SELECT class_id FROM class_subjects WHERE teacher_id = ?').all(staff.id).map((r) => r.class_id))];
}
function classesFor(staff) {
  if (isAdmin(staff) || seesAllClasses(staff)) return db.prepare('SELECT id FROM classes').all().map((r) => r.id);
  return [...new Set([...classTeacherOf(staff), ...subjectClassesOf(staff)])];
}
const canMarkAttendance = (staff, classId) => isAdmin(staff) || classTeacherOf(staff).includes(classId);
const canEnterScores = (staff, classId, subjectId) => has(staff, 'exams_officer')
  || Boolean(db.prepare('SELECT 1 FROM class_subjects WHERE class_id = ? AND subject_id = ? AND teacher_id = ?').get(classId, subjectId, staff.id));
const canWriteTeacherComment = (staff, classId) => isAdmin(staff) || classTeacherOf(staff).includes(classId);
const canViewReports = (staff, classId) => has(staff, 'principal', 'exams_officer') || classTeacherOf(staff).includes(classId);

// ---------- report cards ----------
function isPublished(classId, session, term) {
  const r = db.prepare('SELECT published FROM report_status WHERE class_id = ? AND academic_session = ? AND term = ?').get(classId, session, term);
  return Boolean(r && r.published);
}

function rowTotal(r) {
  const parts = [r.ca1, r.ca2, r.exam];
  if (parts.every((x) => x === null || x === undefined)) return null;
  return parts.reduce((a, x) => a + (x || 0), 0);
}

// Scores for a class/term, grouped by student; used for positions and subject statistics.
function classScores(classId, session, term) {
  const rows = db.prepare(`SELECT sc.*, su.name AS subject FROM scores sc JOIN subjects su ON su.id = sc.subject_id
    WHERE sc.class_id = ? AND sc.academic_session = ? AND sc.term = ?`).all(classId, session, term);
  const byStudent = new Map();
  const bySubject = new Map();
  for (const r of rows) {
    const total = rowTotal(r);
    if (total === null) continue;
    if (!byStudent.has(r.student_id)) byStudent.set(r.student_id, []);
    byStudent.get(r.student_id).push({ ...r, total });
    if (!bySubject.has(r.subject_id)) bySubject.set(r.subject_id, []);
    bySubject.get(r.subject_id).push(total);
  }
  const averages = [...byStudent.entries()].map(([sid, list]) => ({ sid, avg: list.reduce((a, x) => a + x.total, 0) / list.length }));
  return { byStudent, bySubject, averages };
}

function attendanceSummary(studentId, classId, session, term) {
  const d = termDates(session, term);
  const from = d.start || '0000-00-00';
  const to = d.end || '9999-12-31';
  const opened = db.prepare('SELECT COUNT(DISTINCT date) AS n FROM attendance WHERE class_id = ? AND date BETWEEN ? AND ?').get(classId, from, to).n;
  const counts = Object.fromEntries(ATTENDANCE.map((s) => [s, 0]));
  db.prepare('SELECT status, COUNT(*) AS n FROM attendance WHERE student_id = ? AND date BETWEEN ? AND ? GROUP BY status')
    .all(studentId, from, to).forEach((r) => { counts[r.status] = r.n; });
  return { opened, present: counts.present + counts.late, ...counts };
}

function reportSheet(studentId, session, term) {
  const student = db.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
  if (!student) return null;
  const any = db.prepare('SELECT class_id FROM scores WHERE student_id = ? AND academic_session = ? AND term = ? AND class_id IS NOT NULL LIMIT 1')
    .get(studentId, session, term);
  const classId = any ? any.class_id : student.class_id;
  const cls = db.prepare('SELECT * FROM classes WHERE id = ?').get(classId);
  if (!cls) return null;
  const { byStudent, bySubject, averages } = classScores(classId, session, term);
  const mine = (byStudent.get(studentId) || []).sort((a, b) => a.subject.localeCompare(b.subject));
  const subjects = mine.map((r) => {
    const all = bySubject.get(r.subject_id) || [r.total];
    return {
      subject: r.subject, ca1: r.ca1, ca2: r.ca2, exam: r.exam, total: r.total, ...grade(r.total, cls.level),
      class_average: Math.round((all.reduce((a, x) => a + x, 0) / all.length) * 10) / 10,
      highest: Math.max(...all), lowest: Math.min(...all),
    };
  });
  const totalScore = subjects.reduce((a, s) => a + s.total, 0);
  const average = subjects.length ? Math.round((totalScore / subjects.length) * 100) / 100 : 0;
  const myAvg = subjects.length ? totalScore / subjects.length : 0;
  const position = averages.filter((a) => a.avg > myAvg + 1e-9).length + 1;
  const classAverage = averages.length ? Math.round((averages.reduce((a, x) => a + x.avg, 0) / averages.length) * 100) / 100 : 0;
  const remarks = db.prepare('SELECT * FROM report_remarks WHERE student_id = ? AND academic_session = ? AND term = ?').get(studentId, session, term) || {};
  let ratings = {};
  try { ratings = JSON.parse(remarks.ratings || '{}'); } catch (e) { ratings = {}; }
  const dates = termDates(session, term);
  return {
    school: {
      name: getSetting('school_name'), motto: getSetting('school_motto'), address: getSetting('school_address'),
      phones: getSetting('school_phones'), email: getSetting('school_email'),
      principal: getSetting('principal_name'), principal_title: getSetting('principal_title', 'Principal'),
      has_signature: Boolean(getSetting('signature_file')),
    },
    student: {
      id: student.id, admission_no: student.admission_no, name: `${student.surname} ${student.other_names}`,
      gender: student.gender, dob: student.dob, class_name: cls.name, level: cls.level,
    },
    session, term, subjects,
    total: totalScore, obtainable: subjects.length * 100, average, overall: grade(myAvg, cls.level),
    position: subjects.length ? ordinal(position) : '-', class_size: averages.length, class_average: classAverage,
    attendance: attendanceSummary(studentId, classId, session, term),
    ratings, rating_labels: RATINGS, rating_scale: RATING_SCALE,
    teacher_comment: remarks.teacher_comment || '', principal_comment: remarks.principal_comment || '',
    next_term_begins: dates.next_begins || '', grade_scale: gradeScale(cls.level), max: MAX,
    published: isPublished(classId, session, term), class_id: classId,
  };
}

module.exports = {
  TERMS, LEVELS, ATTENDANCE, ROLES, MAX, DEFAULT_CLASSES, DEFAULT_SUBJECTS, RATINGS, RATING_SCALE,
  grade, gradeScale, normalizePhone, localPhone, current, termDates, tempPassword, ordinal,
  isAdmin, has, seesAllClasses, classTeacherOf, subjectClassesOf, classesFor,
  canMarkAttendance, canEnterScores, canWriteTeacherComment, canViewReports,
  isPublished, rowTotal, reportSheet, attendanceSummary,
};
