// Shared school logic: grading, fees, result sheets, IDs.
const crypto = require('crypto');
const { db } = require('../db');

const TERMS = ['First Term', 'Second Term', 'Third Term'];
const APPLY_CLASSES = ['JSS 1', 'JSS 2', 'SS 1', 'SS 2'];
const APP_STATUSES = ['Under Review', 'Invited for Exam', 'Admitted', 'Not Admitted'];

function grade(total) {
  if (total >= 75) return { grade: 'A1', remark: 'Excellent' };
  if (total >= 70) return { grade: 'B2', remark: 'Very Good' };
  if (total >= 65) return { grade: 'B3', remark: 'Good' };
  if (total >= 60) return { grade: 'C4', remark: 'Credit' };
  if (total >= 55) return { grade: 'C5', remark: 'Credit' };
  if (total >= 50) return { grade: 'C6', remark: 'Credit' };
  if (total >= 45) return { grade: 'D7', remark: 'Pass' };
  if (total >= 40) return { grade: 'E8', remark: 'Pass' };
  return { grade: 'F9', remark: 'Fail' };
}

function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function feeSummary(student, term, session) {
  const items = db.prepare('SELECT id, name, amount, boarding_only FROM fee_items ORDER BY sort, id').all()
    .filter((i) => !i.boarding_only || student.boarding);
  const totalDue = items.reduce((s, i) => s + i.amount, 0);
  const payments = db.prepare(`SELECT reference, amount, status, channel, paid_at, created_at FROM payments
    WHERE student_id = ? AND term = ? AND academic_session = ? ORDER BY id DESC`).all(student.id, term, session);
  const paid = payments.filter((p) => p.status === 'success').reduce((s, p) => s + p.amount, 0);
  return { term, session, items, totalDue, paid, outstanding: Math.max(0, totalDue - paid), payments };
}

function resultSheet(student, term, session) {
  const rows = db.prepare(`SELECT subject, ca, exam FROM results WHERE student_id = ? AND term = ? AND academic_session = ?
    ORDER BY id`).all(student.id, term, session);
  if (!rows.length) return null;
  const meta = db.prepare('SELECT * FROM result_meta WHERE student_id = ? AND term = ? AND academic_session = ?')
    .get(student.id, term, session) || {};
  const subjects = rows.map((r) => ({ ...r, total: r.ca + r.exam, ...grade(r.ca + r.exam) }));
  const total = subjects.reduce((s, r) => s + r.total, 0);
  const average = Math.round((total / subjects.length) * 100) / 100;

  // class position by average among classmates with results for the same term
  const classmates = db.prepare(`SELECT r.student_id, AVG(r.ca + r.exam) AS avg FROM results r
    JOIN students s ON s.id = r.student_id
    WHERE s.class_name = ? AND r.term = ? AND r.academic_session = ? GROUP BY r.student_id`)
    .all(student.class_name, term, session);
  const position = classmates.filter((c) => c.avg > total / subjects.length + 1e-9).length + 1;

  return {
    student: { student_id: student.student_id, full_name: student.full_name, class_name: student.class_name },
    term, session, subjects, total, average,
    overall: grade(average),
    position: ordinal(position), classSize: classmates.length,
    attendance: meta.attendance || '',
    teacher_comment: meta.teacher_comment || '',
    principal_comment: meta.principal_comment || '',
    published: meta.published === undefined ? 1 : meta.published,
  };
}

function nextAppNo() {
  const year = new Date().getFullYear();
  const prefix = `OAK-${year}-`;
  const row = db.prepare("SELECT app_no FROM applications WHERE app_no LIKE ? ORDER BY app_no DESC LIMIT 1").get(prefix + '%');
  const n = row ? parseInt(row.app_no.slice(prefix.length), 10) + 1 : 1;
  return prefix + String(n).padStart(4, '0');
}

function nextStudentId() {
  const yy = String(new Date().getFullYear()).slice(-2);
  const prefix = `OAK/${yy}/`;
  const row = db.prepare('SELECT student_id FROM students WHERE student_id LIKE ? ORDER BY student_id DESC LIMIT 1').get(prefix + '%');
  const n = row ? parseInt(row.student_id.slice(prefix.length), 10) + 1 : 1;
  return prefix + String(n).padStart(4, '0');
}

function newPin() {
  const block = () => String(crypto.randomInt(0, 10000)).padStart(4, '0');
  return `${block()}-${block()}-${block()}`;
}

function newPaymentRef() {
  return `OAK-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function tempPassword() {
  return crypto.randomBytes(6).toString('base64url');
}

module.exports = {
  TERMS, APPLY_CLASSES, APP_STATUSES, grade, feeSummary, resultSheet,
  nextAppNo, nextStudentId, newPin, newPaymentRef, tempPassword,
};
