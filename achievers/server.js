const path = require('path');
const express = require('express');
const { seed, PRODUCTION, ADMIN_USER } = require('./seed');
const { db, getSetting } = require('./db');
const { sessionSubject } = require('./lib/auth');
const { localPhone } = require('./lib/school');

// Connect to the database, create tables if needed and add the school's starting data.
const started = seed();
started.catch(() => {}); // reported below and on each request

const app = express();
app.ready = started;
app.disable('x-powered-by');
if (process.env.TRUST_PROXY ? process.env.TRUST_PROXY === '1' : PRODUCTION) app.set('trust proxy', 1);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});
app.use(express.json({ limit: '2mb' }));

app.get('/healthz', (req, res) => started.then(() => res.json({ ok: true }), (e) => res.status(503).json({ ok: false, error: e.message })));

// Every API request waits until the database is ready.
app.use('/api', (req, res, next) => {
  started.then(() => next(), (e) => res.status(503).json({ error: `The school database isn't available: ${e.message}` }));
});

const asyncRoute = (fn) => (req, res, next) => fn(req, res, next).catch(next);

app.get('/api/site', asyncRoute(async (req, res) => {
  const keys = ['school_name', 'school_motto', 'school_address', 'school_phones', 'school_email', 'school_whatsapp', 'principal_name', 'principal_title'];
  const v = {};
  for (const k of keys) v[k] = await getSetting(k);
  res.json({
    name: v.school_name, motto: v.school_motto, address: v.school_address, phones: v.school_phones, email: v.school_email,
    whatsapp: v.school_whatsapp, whatsapp_local: localPhone(v.school_whatsapp), principal: v.principal_name, principal_title: v.principal_title,
  });
}));

// Principal's signature: only for signed-in parents and staff (it appears on report cards)
app.get('/api/signature', asyncRoute(async (req, res) => {
  if (!(await sessionSubject(req, 'parent')) && !(await sessionSubject(req, 'staff'))) return res.status(401).end();
  const file = await db.prepare("SELECT mime, data FROM uploads WHERE name = 'signature'").get();
  if (!file) return res.status(404).end();
  res.setHeader('Content-Type', file.mime);
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.end(Buffer.from(file.data));
}));

app.use('/api/parent', require('./routes/parent'));
app.use('/api/staff', require('./routes/staff'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

app.use(express.static(path.join(__dirname, 'public'), {
  extensions: ['html'],
  setHeaders: (res, file) => { if (file.endsWith('sw.js')) res.setHeader('Cache-Control', 'no-cache'); },
}));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  if (req.path.startsWith('/api')) return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  res.status(500).send('Something went wrong.');
});

const PORT = Number(process.env.PORT) || 3000;
if (require.main === module) {
  started.then(() => {
    app.listen(PORT, () => {
      console.log(`Achievers College running on http://localhost:${PORT}`);
      console.log(`Database: ${process.env.DATABASE_URL ? 'Supabase / PostgreSQL (DATABASE_URL)' : 'embedded PostgreSQL in DATA_DIR'}`);
      console.log(`Parent portal: /portal   Staff panel: /staff (first admin username: ${ADMIN_USER})`);
      if (!PRODUCTION) console.log('Development mode: sample pupils, parents and staff are loaded.');
    });
  }, (e) => {
    console.error(`Startup failed: ${e.message}`);
    process.exit(1);
  });
}

module.exports = app;
