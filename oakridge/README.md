# Oakridge International Academy — Website & Admin Portal

A full school website with a back end:

- **Public site**: About, Academic Programs, News feed, Campus gallery
- **Online Admission** (`/apply`): full form with report card (PDF/JPG) and passport photo (JPG/PNG) uploads
- **Admission Status** (`/admission-status`): Application Number + date of birth → status and downloadable PDF admission letter
- **School Fees** (`/fees`): student sign-in → term balance → pay online → printable receipt with transaction reference and QR code
- **Result Checker** (`/results`): Student ID + term + session + scratch card PIN → printable report sheet with grades and class position
- **Admin Portal** (`/admin`): manage everything above

## Run it

Needs Node.js 22.13 or newer.

```bash
cd oakridge
npm install
npm start
```

Open http://localhost:3000 for the site and http://localhost:3000/admin for the admin portal.
The database (`data/oakridge.db`) and uploaded files (`data/uploads/`) are created automatically on first start.

## Admin sign-in

| Username | Password |
|---|---|
| `admin` | `Oakridge@2026` |

You'll be asked to change this password on first sign-in (Settings → Change your password).
To set your own credentials before the first start instead, set `ADMIN_USERNAME` and `ADMIN_PASSWORD`.
You can add more administrators under Settings.

### What the admin can do

- **Dashboard**: applications pipeline, enrolled students, fees collected vs. expected, recent activity
- **Admissions**: search and filter applications, view uploaded passport and report card, set status
  (Under Review / Invited for Exam / Admitted / Not Admitted), exam date and a note shown to parents,
  download the admission letter, enroll admitted applicants as students (generates Student ID + portal password),
  open or close admissions
- **Students**: add, edit, reset portal passwords, delete
- **Fees & Payments**: edit the fee schedule, see each student's balance per term, view all transactions,
  record offline payments (cash, bank transfer, POS)
- **Results**: enter CA (0–40) and exam (0–60) scores per subject, attendance, teacher and principal comments; publish or hide
- **Result PINs**: generate scratch card PINs per term/session, set uses per PIN, download as CSV
- **News**: create, edit, publish/draft, delete announcements
- **Settings**: current session and term, your password, other administrators

## Test data (seeded on first start)

| What | Value |
|---|---|
| Student | Chinedu Okafor — `OAK/24/0108`, SS 2A |
| Fees portal password | `student123` |
| Result PIN | `8849-2019-4432` (First Term, 2026/2027, 5 uses) |
| Application (Invited for Exam) | `OAK-2026-0041`, date of birth `2014-05-12` |
| Application (Admitted, letter available) | `OAK-2026-0042`, date of birth `2011-09-03` |

## Payments

Without Paystack keys, payments run in **test mode**: a simulated checkout page lets you complete or cancel
a payment. The admin dashboard and fees page both show a test-mode banner. **Don't go live in test mode** —
any signed-in student could mark their own fees as paid.

To use Paystack (test or live keys from your Paystack dashboard):

```bash
PAYSTACK_SECRET_KEY=sk_test_xxx PUBLIC_URL=https://your-domain npm start
```

Set the webhook URL in Paystack to `https://your-domain/api/payments/paystack/webhook`.
Payments are verified server-side (amount and currency checked) before they're marked as paid.
Flutterwave is not wired up yet.

## Other settings

| Variable | Purpose |
|---|---|
| `PORT` | Port to listen on (default 3000) |
| `DATA_DIR` | Where the database and uploads live (default `./data`) |
| `TRUST_PROXY=1` | Set when running behind a reverse proxy |
| `COOKIE_SECURE=1` | Only send login cookies over HTTPS (recommended in production) |

## Privacy and security notes

- Uploaded passport photos and report cards are only viewable by signed-in admins.
- Admission status needs the applicant's date of birth as well as the Application Number, because application
  numbers are sequential and easy to guess.
- Passwords are hashed with scrypt; logins and PIN checks are rate-limited.
- A result PIN locks to the first student who uses it and only works for its own term and session.

## Tests

```bash
npm test
```

Runs an end-to-end check of admissions, fees, receipts, results, PINs and the admin API against a temporary database.
