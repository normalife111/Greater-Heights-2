const crypto = require('crypto');
const { db } = require('../db');

const COOKIE = { staff: 'ach_staff', parent: 'ach_parent' };
const TTL_MS = { staff: 10 * 3600 * 1000, parent: 30 * 24 * 3600 * 1000 };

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

async function requireStaff(req, res, next) {
  const id = await sessionSubject(req, 'staff');
  const staff = id && await db.prepare('SELECT id, name, username, phone, email, roles, must_change FROM staff WHERE id = ? AND active = 1').get(id);
  if (!staff) return res.status(401).json({ error: 'Please sign in.' });
  staff.roles = staff.roles ? staff.roles.split(',') : [];
  req.staff = staff;
  next();
}

async function requireParent(req, res, next) {
  const id = await sessionSubject(req, 'parent');
  const parent = id && await db.prepare('SELECT id, name, phone, email, must_change FROM parents WHERE id = ?').get(id);
  if (!parent) return res.status(401).json({ error: 'Please sign in.' });
  req.parent = parent;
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

module.exports = { startSession, endSession, endAllSessions, sessionSubject, requireStaff, requireParent, rateLimit };
