const express = require('express');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const QRCode = require('qrcode');
const { db, verifyPassword, getSetting, DATA_DIR } = require('../db');
const { startSession, endSession, requireStudent, sessionSubject, rateLimit } = require('../lib/auth');
const S = require('../lib/school');
const { admissionLetter } = require('../lib/letter');

const router = express.Router();

const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED = {
  report_card: { '.pdf': 'application/pdf', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' },
  passport: { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png' },
};
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => cb(null, crypto.randomBytes(16).toString('hex') + path.extname(file.originalname).toLowerCase()),
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 2 },
  fileFilter: (req, file, cb) => {
    const allowed = ALLOWED[file.fieldname];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed && allowed[ext] && allowed[ext] === file.mimetype) return cb(null, true);
    cb(new Error(file.fieldname === 'passport'
      ? 'Passport photograph must be a JPG or PNG image.'
      : 'Report card must be a PDF or JPG file.'));
  },
});

const PAYSTACK_SECRET = process.env.PAYSTACK_SECRET_KEY || '';
const paystackEnabled = () => Boolean(PAYSTACK_SECRET);
// The simulated checkout exists only for development; it is never available in production.
const testCheckout = () => !paystackEnabled() && process.env.NODE_ENV !== 'production';
const paymentMode = () => (paystackEnabled() ? 'paystack' : testCheckout() ? 'test' : 'offline');
const baseUrl = (req) => process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`;

// ---------- site info & news ----------
router.get('/site', (req, res) => {
  res.json({
    current_session: getSetting('current_session'),
    current_term: getSetting('current_term'),
    admissions_open: getSetting('admissions_open') === '1',
    terms: S.TERMS,
    classes: S.APPLY_CLASSES,
    fee_items: db.prepare('SELECT name, amount, boarding_only FROM fee_items ORDER BY sort, id').all(),
    payment_mode: paymentMode(),
    contact: {
      address: getSetting('school_address', ''), phone: getSetting('school_phone', ''),
      email: getSetting('school_email', ''), whatsapp: getSetting('school_whatsapp', ''),
    },
  });
});

router.get('/news', (req, res) => {
  res.json(db.prepare('SELECT id, title, body, published_on FROM news WHERE is_published = 1 ORDER BY published_on DESC, id DESC LIMIT 20').all());
});

// ---------- admissions ----------
const cleanup = (files) => Object.values(files || {}).flat().forEach((f) => fs.unlink(f.path, () => {}));

router.post('/admissions', rateLimit('apply', 20, 60 * 60 * 1000), (req, res) => {
  upload.fields([{ name: 'report_card', maxCount: 1 }, { name: 'passport', maxCount: 1 }])(req, res, (err) => {
    if (err) {
      cleanup(req.files);
      const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Each file must be 5 MB or smaller.' : err.message;
      return res.status(400).json({ error: msg });
    }
    if (getSetting('admissions_open') !== '1') {
      cleanup(req.files);
      return res.status(403).json({ error: 'Admissions are currently closed.' });
    }
    const b = req.body;
    const required = ['full_name', 'dob', 'gender', 'nationality', 'state_of_origin', 'class_applying', 'academic_session',
      'previous_school', 'parent_name', 'parent_phone', 'parent_email', 'home_address'];
    const missing = required.filter((k) => !String(b[k] || '').trim());
    if (missing.length) { cleanup(req.files); return res.status(400).json({ error: 'Please complete all required fields.', missing }); }
    if (!req.files?.report_card || !req.files?.passport) {
      cleanup(req.files);
      return res.status(400).json({ error: 'Please upload both the last term report card and a passport photograph.' });
    }
    if (!S.APPLY_CLASSES.includes(b.class_applying)) { cleanup(req.files); return res.status(400).json({ error: 'Invalid class selected.' }); }
    if (!['Male', 'Female'].includes(b.gender)) { cleanup(req.files); return res.status(400).json({ error: 'Invalid gender.' }); }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.parent_email)) { cleanup(req.files); return res.status(400).json({ error: 'Please enter a valid email address.' }); }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.dob)) { cleanup(req.files); return res.status(400).json({ error: 'Please enter a valid date of birth.' }); }

    const t = (k) => String(b[k]).trim().slice(0, 300);
    let appNo;
    for (let i = 0; i < 5; i++) {
      appNo = S.nextAppNo();
      try {
        db.prepare(`INSERT INTO applications (app_no, full_name, dob, gender, nationality, state_of_origin, class_applying,
          academic_session, previous_school, report_card_file, passport_file, parent_name, parent_phone, parent_email, home_address)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
          appNo, t('full_name'), t('dob'), t('gender'), t('nationality'), t('state_of_origin'), t('class_applying'),
          t('academic_session'), t('previous_school'), req.files.report_card[0].filename, req.files.passport[0].filename,
          t('parent_name'), t('parent_phone'), t('parent_email'), t('home_address'));
        return res.status(201).json({ app_no: appNo });
      } catch (e) {
        if (!String(e.message).includes('UNIQUE')) { cleanup(req.files); throw e; }
      }
    }
    cleanup(req.files);
    res.status(500).json({ error: 'Could not create application. Please try again.' });
  });
});

function findApplication(appNo, dob) {
  if (!appNo || !dob) return null;
  return db.prepare('SELECT * FROM applications WHERE app_no = ? AND dob = ?').get(String(appNo).trim().toUpperCase(), String(dob).trim());
}

router.post('/admissions/status', rateLimit('status', 30), (req, res) => {
  const app = findApplication(req.body.app_no, req.body.dob);
  if (!app) return res.status(404).json({ error: 'No application matches that Application Number and date of birth.' });
  res.json({
    app_no: app.app_no, full_name: app.full_name, class_applying: app.class_applying,
    academic_session: app.academic_session, status: app.status, exam_date: app.exam_date,
    note: app.admin_note || '', letter_available: app.status === 'Admitted',
  });
});

router.get('/admissions/letter', rateLimit('letter', 30), (req, res) => {
  const app = findApplication(req.query.app_no, req.query.dob);
  if (!app) return res.status(404).send('Application not found.');
  if (app.status !== 'Admitted') return res.status(403).send('An admission letter is only available for admitted applicants.');
  admissionLetter(app, res);
});

// ---------- student portal (fees) ----------
router.post('/student/login', rateLimit('student-login', 10), (req, res) => {
  const sid = String(req.body.student_id || '').trim().toUpperCase();
  const st = db.prepare('SELECT * FROM students WHERE student_id = ?').get(sid);
  if (!st || !verifyPassword(req.body.password || '', st.password_hash)) {
    return res.status(401).json({ error: 'Incorrect Student ID or password.' });
  }
  startSession(req, res, 'student', st.id);
  res.json({ ok: true });
});

router.post('/student/logout', (req, res) => { endSession(req, res, 'student'); res.json({ ok: true }); });

router.get('/student/me', requireStudent, (req, res) => res.json(req.student));

function validTermSession(term, session) {
  return S.TERMS.includes(term) && /^\d{4}\/\d{4}$/.test(session || '');
}

router.get('/student/fees', requireStudent, (req, res) => {
  const term = req.query.term || getSetting('current_term');
  const session = req.query.session || getSetting('current_session');
  if (!validTermSession(term, session)) return res.status(400).json({ error: 'Invalid term or session.' });
  res.json(S.feeSummary(req.student, term, session));
});

router.post('/student/pay', requireStudent, async (req, res) => {
  const { term, session } = req.body;
  if (!validTermSession(term, session)) return res.status(400).json({ error: 'Invalid term or session.' });
  if (paymentMode() === 'offline') {
    return res.status(503).json({ error: 'Online payment is not available yet. Please pay at the Bursary or by bank transfer.' });
  }
  const summary = S.feeSummary(req.student, term, session);
  const amount = Math.round(Number(req.body.amount || summary.outstanding));
  if (summary.outstanding <= 0) return res.status(400).json({ error: 'There is no outstanding balance for this term.' });
  if (!Number.isFinite(amount) || amount < 1000 || amount > summary.outstanding) {
    return res.status(400).json({ error: `Enter an amount between ₦1,000 and ₦${summary.outstanding.toLocaleString('en-NG')}.` });
  }
  const reference = S.newPaymentRef();
  db.prepare('INSERT INTO payments (reference, student_id, term, academic_session, amount, channel) VALUES (?, ?, ?, ?, ?, ?)')
    .run(reference, req.student.id, term, session, amount, paystackEnabled() ? 'paystack' : 'test');

  if (!paystackEnabled()) return res.json({ reference, checkout_url: `/pay-test.html?ref=${encodeURIComponent(reference)}` });

  try {
    const email = db.prepare('SELECT parent_email FROM students WHERE id = ?').get(req.student.id).parent_email
      || `${req.student.student_id.replace(/\//g, '').toLowerCase()}@students.oakridge.invalid`;
    const r = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: { Authorization: `Bearer ${PAYSTACK_SECRET}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email, amount: amount * 100, currency: 'NGN', reference,
        callback_url: `${baseUrl(req)}/api/payments/paystack/callback`,
        metadata: { student_id: req.student.student_id, term, session },
      }),
    });
    const data = await r.json();
    if (!data.status) throw new Error(data.message || 'Paystack error');
    res.json({ reference, checkout_url: data.data.authorization_url });
  } catch (e) {
    db.prepare("UPDATE payments SET status = 'failed', note = ? WHERE reference = ?").run(String(e.message).slice(0, 200), reference);
    res.status(502).json({ error: 'Could not reach the payment gateway. Please try again.' });
  }
});

function markPaid(reference) {
  db.prepare("UPDATE payments SET status = 'success', paid_at = datetime('now') WHERE reference = ? AND status != 'success'").run(reference);
}

// Test-mode checkout (only when no Paystack keys are configured)
router.get('/payments/test/:ref', requireStudent, (req, res) => {
  if (!testCheckout()) return res.status(404).json({ error: 'Test checkout is disabled.' });
  const p = db.prepare('SELECT reference, amount, term, academic_session, status FROM payments WHERE reference = ? AND student_id = ?')
    .get(req.params.ref, req.student.id);
  if (!p) return res.status(404).json({ error: 'Payment not found.' });
  res.json(p);
});

router.post('/payments/test/:ref', requireStudent, (req, res) => {
  if (!testCheckout()) return res.status(404).json({ error: 'Test checkout is disabled.' });
  const p = db.prepare("SELECT * FROM payments WHERE reference = ? AND student_id = ? AND status = 'pending'").get(req.params.ref, req.student.id);
  if (!p) return res.status(404).json({ error: 'Payment not found or already processed.' });
  if (req.body.outcome === 'success') markPaid(p.reference);
  else db.prepare("UPDATE payments SET status = 'failed', note = 'Cancelled in test checkout' WHERE reference = ?").run(p.reference);
  res.json({ ok: true, status: req.body.outcome === 'success' ? 'success' : 'failed' });
});

async function verifyPaystack(reference) {
  const r = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${PAYSTACK_SECRET}` },
  });
  const data = await r.json();
  const p = db.prepare('SELECT * FROM payments WHERE reference = ?').get(reference);
  if (!p) return null;
  if (data.status && data.data.status === 'success' && data.data.amount === p.amount * 100 && data.data.currency === 'NGN') {
    markPaid(reference);
  } else if (data.status && ['failed', 'abandoned', 'reversed'].includes(data.data.status)) {
    db.prepare("UPDATE payments SET status = 'failed', note = ? WHERE reference = ? AND status = 'pending'").run(data.data.status, reference);
  }
  return db.prepare('SELECT status FROM payments WHERE reference = ?').get(reference).status;
}

router.get('/payments/paystack/callback', async (req, res) => {
  const ref = String(req.query.reference || '');
  if (!paystackEnabled() || !ref) return res.redirect('/fees.html');
  try { await verifyPaystack(ref); } catch (e) { /* receipt page shows pending */ }
  res.redirect(`/receipt.html?ref=${encodeURIComponent(ref)}`);
});

// Paystack webhook: raw body is captured in server.js for signature checking
router.post('/payments/paystack/webhook', async (req, res) => {
  if (!paystackEnabled()) return res.sendStatus(404);
  const sig = crypto.createHmac('sha512', PAYSTACK_SECRET).update(req.rawBody || '').digest('hex');
  if (sig !== req.headers['x-paystack-signature']) return res.sendStatus(401);
  if (req.body?.event === 'charge.success' && req.body.data?.reference) {
    try { await verifyPaystack(req.body.data.reference); } catch (e) { /* ignore */ }
  }
  res.sendStatus(200);
});

// Receipt: visible to the paying student or any admin
router.get('/receipt/:ref', async (req, res) => {
  const p = db.prepare(`SELECT p.*, s.student_id AS sid, s.full_name, s.class_name FROM payments p
    JOIN students s ON s.id = p.student_id WHERE p.reference = ?`).get(req.params.ref);
  const studentId = sessionSubject(req, 'student');
  const isAdmin = Boolean(sessionSubject(req, 'admin'));
  if (!p || (!isAdmin && studentId !== p.student_id)) return res.status(404).json({ error: 'Receipt not found.' });
  const verifyUrl = `${baseUrl(req)}/verify-receipt.html?ref=${encodeURIComponent(p.reference)}`;
  res.json({
    reference: p.reference, amount: p.amount, status: p.status, channel: p.channel, paid_at: p.paid_at,
    created_at: p.created_at, term: p.term, session: p.academic_session,
    student: { student_id: p.sid, full_name: p.full_name, class_name: p.class_name },
    balance: S.feeSummary({ id: p.student_id, boarding: db.prepare('SELECT boarding FROM students WHERE id = ?').get(p.student_id).boarding }, p.term, p.academic_session).outstanding,
    qr: await QRCode.toDataURL(verifyUrl, { margin: 1, width: 180, color: { dark: '#14264b' } }),
    verify_url: verifyUrl,
  });
});

// Public verification target for the QR code (limited details)
router.get('/receipt/:ref/verify', rateLimit('verify', 60), (req, res) => {
  const p = db.prepare(`SELECT p.reference, p.amount, p.status, p.paid_at, p.term, p.academic_session, s.full_name FROM payments p
    JOIN students s ON s.id = p.student_id WHERE p.reference = ?`).get(req.params.ref);
  if (!p) return res.status(404).json({ error: 'No payment with this reference exists.' });
  const masked = p.full_name.split(' ').map((w) => w[0] + '*'.repeat(Math.max(1, w.length - 1))).join(' ');
  res.json({ reference: p.reference, amount: p.amount, status: p.status, paid_at: p.paid_at, term: p.term, session: p.academic_session, student: masked });
});

// ---------- result checker ----------
router.post('/results/check', rateLimit('results', 15), (req, res) => {
  const sid = String(req.body.student_id || '').trim().toUpperCase();
  const pin = String(req.body.pin || '').trim();
  const { term, session } = req.body;
  if (!validTermSession(term, session)) return res.status(400).json({ error: 'Select a valid term and session.' });
  const student = db.prepare('SELECT * FROM students WHERE student_id = ?').get(sid);
  const pinRow = db.prepare('SELECT * FROM result_pins WHERE pin = ?').get(pin);
  if (!student || !pinRow) return res.status(401).json({ error: 'Invalid Student ID or PIN.' });
  if (pinRow.term !== term || pinRow.academic_session !== session) {
    return res.status(401).json({ error: `This PIN is valid for ${pinRow.term}, ${pinRow.academic_session} only.` });
  }
  if (pinRow.student_id && pinRow.student_id !== student.id) return res.status(401).json({ error: 'This PIN has already been used by another student.' });
  if (pinRow.uses >= pinRow.max_uses) return res.status(401).json({ error: 'This PIN has reached its maximum number of uses.' });
  const sheet = S.resultSheet(student, term, session);
  if (!sheet || !sheet.published) return res.status(404).json({ error: 'Results for this term have not been published yet. Your PIN was not used.' });
  db.prepare('UPDATE result_pins SET uses = uses + 1, student_id = ? WHERE id = ?').run(student.id, pinRow.id);
  res.json({ ...sheet, pin_uses_left: pinRow.max_uses - pinRow.uses - 1 });
});

module.exports = router;
