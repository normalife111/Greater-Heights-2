const crypto = require('crypto');
const { db } = require('../db');

const COOKIE = { admin: 'oak_admin', student: 'oak_student' };
const TTL_MS = { admin: 8 * 3600 * 1000, student: 2 * 3600 * 1000 };

function parseCookies(req) {
  const out = {};
  const header = req.headers.cookie;
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function cookieFlags(req, maxAgeSec) {
  const forced = process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === '1' : process.env.NODE_ENV === 'production';
  const secure = forced || req.secure;
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure ? '; Secure' : ''}`;
}

function startSession(req, res, kind, subjectId) {
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, kind, subject_id, expires_at) VALUES (?, ?, ?, ?)')
    .run(token, kind, subjectId, Date.now() + TTL_MS[kind]);
  res.append('Set-Cookie', `${COOKIE[kind]}=${token}; ${cookieFlags(req, TTL_MS[kind] / 1000)}`);
}

function endSession(req, res, kind) {
  const token = parseCookies(req)[COOKIE[kind]];
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  res.append('Set-Cookie', `${COOKIE[kind]}=; ${cookieFlags(req, 0)}`);
}

function sessionSubject(req, kind) {
  const token = parseCookies(req)[COOKIE[kind]];
  if (!token) return null;
  const row = db.prepare('SELECT subject_id, expires_at FROM sessions WHERE token = ? AND kind = ?').get(token, kind);
  if (!row || row.expires_at < Date.now()) return null;
  return row.subject_id;
}

function requireAdmin(req, res, next) {
  const id = sessionSubject(req, 'admin');
  const admin = id && db.prepare('SELECT id, username, name, must_change FROM admins WHERE id = ?').get(id);
  if (!admin) return res.status(401).json({ error: 'Please sign in as an administrator.' });
  req.admin = admin;
  next();
}

function requireStudent(req, res, next) {
  const id = sessionSubject(req, 'student');
  const student = id && db.prepare('SELECT id, student_id, full_name, class_name, boarding FROM students WHERE id = ?').get(id);
  if (!student) return res.status(401).json({ error: 'Please sign in with your Student ID.' });
  req.student = student;
  next();
}

// Simple in-memory limiter for login / PIN attempts.
const attempts = new Map();
function rateLimit(name, max = 10, windowMs = 15 * 60 * 1000) {
  return (req, res, next) => {
    const key = `${name}:${req.ip}`;
    const now = Date.now();
    const entry = attempts.get(key);
    if (!entry || entry.reset < now) {
      attempts.set(key, { count: 1, reset: now + windowMs });
      return next();
    }
    if (entry.count >= max) {
      return res.status(429).json({ error: 'Too many attempts. Please wait a few minutes and try again.' });
    }
    entry.count++;
    next();
  };
}

module.exports = { startSession, endSession, sessionSubject, requireAdmin, requireStudent, rateLimit };
