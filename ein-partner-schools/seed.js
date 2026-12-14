// First start: creates the first administrator. Sample schools only outside production.
const { db, ready, hashPassword, tx } = require('./db');

const PRODUCTION = process.env.NODE_ENV === 'production';
const ADMIN_USER = (process.env.ADMIN_USERNAME || 'admin').toLowerCase();
const ADMIN_PASS = process.env.ADMIN_PASSWORD || (PRODUCTION ? '' : 'EinAdmin@2026');
const WITH_SAMPLES = process.env.SEED_SAMPLE_DATA ? process.env.SEED_SAMPLE_DATA === '1' : !PRODUCTION;
const count = async (t) => (await db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get()).n;

async function seed() {
  await ready();
  await tx(async () => {
    if ((await count('admins')) === 0) {
      if (!ADMIN_PASS) throw new Error('No administrator exists yet. Set ADMIN_PASSWORD (at least 10 characters) for the first start.');
      if (PRODUCTION && ADMIN_PASS.length < 10) throw new Error('ADMIN_PASSWORD must be at least 10 characters.');
      await db.prepare('INSERT INTO admins (name, username, password_hash, must_change) VALUES (?, ?, ?, ?)')
        .run('EIN Administrator', ADMIN_USER, hashPassword(ADMIN_PASS), 1); // must choose their own password at first login
    }
    if (WITH_SAMPLES && (await count('schools')) === 0) {
      // Made-up sample data for development only.
      const id = (await db.prepare(`INSERT INTO schools (name, contact_name, city, state, phone, email, package, teachers, password_hash, must_change)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`).run('Sample Model School', 'Mrs Ada Sample', 'Ikeja', 'Lagos', '08030000000', 'school@example.com',
        'Standard Partnership', 24, hashPassword('School@2026'))).lastInsertRowid;
      await db.prepare('INSERT INTO accounts (school_id, session_label, amount, paid, outstanding, balance) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, '2026/2027 First Term', 100000, 60000, 40000, 0);
      await db.prepare('INSERT INTO classes (school_id, title, starts_at, link) VALUES (NULL, ?, ?, ?)')
        .run('School Owners’ Training', '2027-01-08T10:00', 'https://meet.google.com/sample-link');
      await db.prepare(`INSERT INTO registrations (contact_name, school_name, city, state, phone, email, package, teachers)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run('Mr Tunde Example', 'Example Heights Academy', 'Abeokuta', 'Ogun', '08060000000', 'example@example.com', 'Premium Partnership', 18);
    }
  });
}

module.exports = { seed, PRODUCTION, ADMIN_USER };
