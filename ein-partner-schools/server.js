const path = require('path');
const express = require('express');
const { seed, PRODUCTION, ADMIN_USER } = require('./seed');

// Connect to the database, create tables if needed and add the first administrator.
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
app.use(express.json({ limit: '200kb' }));

app.get('/healthz', (req, res) => started.then(() => res.json({ ok: true }), (e) => res.status(503).json({ ok: false, error: e.message })));

app.use('/api', (req, res, next) => {
  started.then(() => next(), (e) => res.status(503).json({ error: `The database isn't available: ${e.message}` }));
});
app.use('/api', require('./routes/public'));
app.use('/api/school', require('./routes/school'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid request.' });
  if (req.path.startsWith('/api')) return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  res.status(500).send('Something went wrong.');
});

const PORT = Number(process.env.PORT) || 3000;
if (require.main === module) {
  started.then(() => {
    app.listen(PORT, () => {
      console.log(`EIN Partner Schools running on http://localhost:${PORT}`);
      console.log(`Database: ${process.env.DATABASE_URL ? 'Supabase / PostgreSQL (DATABASE_URL)' : 'embedded PostgreSQL in DATA_DIR'}`);
      console.log(`School portal: /portal   Admin panel: /admin (first admin username: ${ADMIN_USER})`);
    });
  }, (e) => {
    console.error(`Startup failed: ${e.message}`);
    process.exit(1);
  });
}

module.exports = app;
