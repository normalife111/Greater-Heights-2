const path = require('path');
const express = require('express');
const { seed, PRODUCTION, ADMIN_USER } = require('./seed');

try {
  seed();
} catch (e) {
  console.error(`Startup failed: ${e.message}`);
  process.exit(1);
}

const { getSetting, DATA_DIR } = require('./db');
const { sessionSubject } = require('./lib/auth');
const { localPhone } = require('./lib/school');

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY ? process.env.TRUST_PROXY === '1' : PRODUCTION) app.set('trust proxy', 1);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});
app.use(express.json({ limit: '2mb' }));

app.get('/healthz', (req, res) => res.json({ ok: true }));

app.get('/api/site', (req, res) => {
  res.json({
    name: getSetting('school_name'), motto: getSetting('school_motto'), address: getSetting('school_address'),
    phones: getSetting('school_phones'), email: getSetting('school_email'),
    whatsapp: getSetting('school_whatsapp'), whatsapp_local: localPhone(getSetting('school_whatsapp')),
    principal: getSetting('principal_name'), principal_title: getSetting('principal_title'),
  });
});

// Principal's signature: only for signed-in parents and staff (it appears on report cards)
app.get('/api/signature', (req, res) => {
  if (!sessionSubject(req, 'parent') && !sessionSubject(req, 'staff')) return res.status(401).end();
  const file = getSetting('signature_file');
  if (!file) return res.status(404).end();
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.sendFile(path.join(DATA_DIR, 'uploads', path.basename(file)));
});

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
  app.listen(PORT, () => {
    console.log(`Achievers College running on http://localhost:${PORT}`);
    console.log(`Parent portal: /portal   Staff panel: /staff (first admin username: ${ADMIN_USER})`);
    if (!PRODUCTION) console.log('Development mode: sample pupils, parents and staff are loaded.');
  });
}

module.exports = app;
