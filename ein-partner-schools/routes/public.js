// Forms on the public website: registration and enquiry.
const { db } = require('../db');
const { rateLimit } = require('../lib/auth');
const Router = require('../lib/async-router');
const { str, int, bad, isEmail, isDate, PACKAGES } = require('../lib/util');

const router = Router();

router.post('/register', rateLimit('register', 8, 60 * 60 * 1000), async (req, res) => {
  const b = req.body || {};
  if (str(b.website)) return res.status(201).json({ ok: true }); // hidden field: bots fill it in
  const r = {
    contact_name: str(b.name, 120), school_name: str(b.school, 160), address: str(b.address, 400), city: str(b.city, 80), state: str(b.state, 80),
    phone: str(b.phone, 30), email: str(b.email, 160).toLowerCase(), year_established: str(b.year, 4), eps_number: str(b.eps, 60),
    package: PACKAGES.includes(b.package) ? b.package : 'Standard Partnership',
    date_owner: str(b['date-owner'], 10), date_admin: str(b['date-admin'], 10), date_teachers: str(b['date-teachers'], 10), date_parents: str(b['date-parents'], 10),
    teachers: int(b.teachers),
  };
  if (!r.contact_name || !r.school_name || !r.address || !r.city || !r.state || !r.phone) return bad(res, 'Please fill in all the required fields.');
  if (!isEmail(r.email)) return bad(res, 'Please enter a valid email address.');
  if (!/^[0-9+\s\-()]{7,20}$/.test(r.phone)) return bad(res, 'Please enter a valid phone number.');
  if (!r.teachers || r.teachers < 1 || r.teachers > 5000) return bad(res, 'Please enter the total number of teachers.');
  if (![r.date_owner, r.date_admin, r.date_teachers, r.date_parents].every(isDate)) return bad(res, 'Please check the training dates.');
  const cols = Object.keys(r);
  const { lastInsertRowid } = await db.prepare(`INSERT INTO registrations (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map((c) => (r[c] === '' ? null : r[c])));
  res.status(201).json({ ok: true, reference: `EIN-${String(lastInsertRowid).padStart(4, '0')}` });
});

router.post('/enquiry', rateLimit('enquiry', 15, 60 * 60 * 1000), async (req, res) => {
  const b = req.body || {};
  const school = str(b.school, 160); const person = str(b.person, 120); const pkg = str(b.pkg, 80);
  if (!school && !person) return res.json({ ok: true }); // nothing worth saving
  await db.prepare('INSERT INTO enquiries (school, person, package) VALUES (?, ?, ?)').run(school, person, pkg);
  res.status(201).json({ ok: true });
});

module.exports = router;
