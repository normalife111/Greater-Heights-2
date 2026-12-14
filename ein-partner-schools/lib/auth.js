const crypto = require('crypto');
const { db } = require('../db');

const COOKIE = { admin: 'ein_admin', school: 'ein_school' };
const TTL_MS = { admin: 10 * 3600 * 1000, school: 30 * 24 * 3600 * 1000 };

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

async function startSession(req, res, kind, subjectId) {
  await db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  const token = crypto.randomBytes(32).toString('hex');
  await db.prepare('INSERT INTO sessions (token, kind, subject_id, expires_at) VALUES (?, ?, ?, ?)')
    .run(token, kind, subjectId, Date.now() + TTL_MS[kind]);
  res.append('Set-Cookie', `${COOKIE[kind]}=${token}; ${cookieFlags(req, TTL_MS[kind] / 1000)}`);
}

async function endSession(req, res, kind) {
  const token = parseCookies(req)[COOKIE[kind]];
  if (token) await db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  res.append('Set-Cookie', `${COOKIE[kind]}=; ${cookieFlags(req, 0)}`);
}

async function sessionSubject(req, kind) {
  const token = parseCookies(req)[COOKIE[kind]];
  if (!token) return null;
  const row = await db.prepare('SELECT subject_id, expires_at FROM sessions WHERE token = ? AND kind = ?').get(token, kind);
  if (!row || row.expires_at < Date.now()) return null;
  return row.subject_id;
}

async function requireAdmin(req, res, next) {
  const id = await sessionSubject(req, 'admin');
  const admin = id && await db.prepare('SELECT id, name, username, must_change FROM admins WHERE id = ? AND active = 1').get(id);
  if (!admin) return res.status(401).json({ error: 'Please sign in.' });
  req.admin = admin;
  next();
}

async function requireSchool(req, res, next) {
  const id = await sessionSubject(req, 'school');
  const school = id && await db.prepare('SELECT id, name, contact_name, email, phone, package, must_change FROM schools WHERE id = ? AND active = 1').get(id);
  if (!school) return res.status(401).json({ error: 'Please sign in.' });
  req.school = school;
  next();
}

async function endAllSessions(kind, subjectId) {
  await db.prepare('DELETE FROM sessions WHERE kind = ? AND subject_id = ?').run(kind, subjectId);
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

module.exports = { startSession, endSession, endAllSessions, sessionSubject, requireAdmin, requireSchool, rateLimit };
