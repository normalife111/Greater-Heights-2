const path = require('path');
const express = require('express');
const { seed, DEFAULT_ADMIN_USER, PRODUCTION } = require('./seed');

try {
  seed({ quiet: true });
} catch (e) {
  console.error(`Startup failed: ${e.message}`);
  process.exit(1);
}

const app = express();
app.disable('x-powered-by');
// Hosting platforms (Render, Railway, Nginx) sit behind a proxy that terminates HTTPS.
if (process.env.TRUST_PROXY ? process.env.TRUST_PROXY === '1' : PRODUCTION) app.set('trust proxy', 1);

app.get('/healthz', (req, res) => res.json({ ok: true }));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

// keep the raw body so the Paystack webhook signature can be checked
app.use(express.json({ limit: '1mb', verify: (req, res, buf) => { req.rawBody = buf; } }));

app.use('/api/admin', require('./routes/admin'));
app.use('/api', require('./routes/public'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  if (req.path.startsWith('/api')) return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  res.status(500).send('Something went wrong.');
});

const PORT = Number(process.env.PORT) || 3000;
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Oakridge International Academy running on http://localhost:${PORT}`);
    console.log(`Admin panel: /admin  (first admin username: ${DEFAULT_ADMIN_USER})`);
    if (!process.env.PAYSTACK_SECRET_KEY) {
      console.log(PRODUCTION
        ? 'Payments: online payment is OFF until PAYSTACK_SECRET_KEY is set. Offline payments can still be recorded by admins.'
        : 'Payments: TEST MODE (set PAYSTACK_SECRET_KEY to use Paystack)');
    }
  });
}

module.exports = app;
