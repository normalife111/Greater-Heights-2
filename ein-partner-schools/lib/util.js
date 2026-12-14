const str = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const int = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Math.round(Number(v)));
const money = (v) => { const n = int(String(v ?? '').replace(/[₦,\s]/g, '')); return n === null ? 0 : n; };
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const isEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e || '');
const isDate = (d) => !d || (/^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)));
const isDateTime = (d) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(d || '') && !Number.isNaN(Date.parse(d));
const isLink = (l) => !l || /^https:\/\/[^\s]+$/i.test(l);
const isUnique = (e) => e && (e.code === '23505' || /unique|duplicate key/i.test(String(e.message)));
// Lagos is UTC+1 all year
const lagosNow = (offsetMinutes = 0) => new Date(Date.now() + 3600000 + offsetMinutes * 60000).toISOString().slice(0, 16);
const PACKAGES = ['Standard Partnership', 'Premium Partnership'];

function tempPassword() {
  const words = ['Lagos', 'Abuja', 'Kano', 'Enugu', 'Delta', 'Benin', 'Jos', 'Ilorin', 'Owerri', 'Calabar'];
  const crypto = require('crypto');
  return `${words[crypto.randomInt(words.length)]}-${crypto.randomInt(1000, 9999)}-${crypto.randomInt(100, 999)}`;
}

module.exports = { str, int, money, bad, isEmail, isDate, isDateTime, isLink, isUnique, lagosNow, tempPassword, PACKAGES };
