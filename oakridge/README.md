# Oakridge International Academy — Website & School Portal

The school's public website plus online admissions, fees, results and an admin panel to run them.

- **Public site**: About, Academic Programs, News, Campus gallery, contact details
- **Online Admission** (`/apply`): application form with report card (PDF/JPG) and passport photo (JPG/PNG) uploads
- **Admission Status** (`/admission-status`): Application Number + date of birth → status, plus a PDF admission letter for admitted applicants
- **School Fees** (`/fees`): student sign-in → term balance → pay with Paystack → receipt with transaction reference and QR code
- **Result Checker** (`/results`): Student ID + term + session + scratch card PIN → report sheet with grades and class position
- **Admin Portal** (`/admin`): manage admissions, students, fees, results, PINs, news, contact details, administrators and backups

## Launch checklist

1. **Get from the school**: their real address, phone, email and WhatsApp number; a Paystack account
   (business verified, so live keys work); the domain they want (e.g. `oakridgeacademy.edu.ng`).
2. **Deploy** (see below) with `NODE_ENV=production`, a strong `ADMIN_PASSWORD`, `PUBLIC_URL` and a persistent disk.
3. **Sign in at `/admin`** and, under Settings, enter the school's contact details and confirm the current session and term.
4. **Check the fee schedule** under Fees & Payments.
5. **Add real news** under News (the site launches with none).
6. **Add Paystack**: set `PAYSTACK_SECRET_KEY`, and in the Paystack dashboard set the webhook URL to
   `https://<your-domain>/api/payments/paystack/webhook`. Make one small real payment end to end before announcing.
7. **Add the other staff** who need access under Settings → Administrators (each gets their own login).
8. **Replace the campus building photo** (`public/img/campus-building.jpg`) if it isn't the client's own campus:
   the signage in the current photo reads "Greenminds School Lagos".
9. **Download a backup** from Settings to confirm it works, and agree with the school who downloads one each week.

## Deploying

The site is a Node.js app (Node 22.13+) that stores its data in a SQLite database and an uploads folder inside
`DATA_DIR`. **That folder must be on a persistent disk**, otherwise applications, payments and results are lost
whenever the server restarts. Ordinary static web hosting can't run it.

### Option A: Render (simplest)

`oakridge/render.yaml` is a Render blueprint for this site. Copy it to the repository root as `render.yaml`, then in Render choose **New → Blueprint**, select this repository, and fill in
the values it asks for. It creates the web service with a 5 GB disk mounted at `/data`. A paid instance is needed
for the persistent disk. Then add the school's domain under the service's Settings → Custom Domains.

### Option B: Any server or platform with Docker

```bash
cd oakridge
docker build -t oakridge .
docker run -d --name oakridge -p 3000:3000 -v oakridge-data:/data \
  -e ADMIN_PASSWORD='choose-a-strong-password' \
  -e PUBLIC_URL='https://www.example.edu.ng' \
  -e PAYSTACK_SECRET_KEY='sk_live_...' \
  oakridge
```

Put it behind HTTPS (the hosting platform, Nginx or Caddy).

### Option C: A VPS without Docker

```bash
cd oakridge
npm ci --omit=dev
NODE_ENV=production DATA_DIR=/var/lib/oakridge ADMIN_PASSWORD='...' PUBLIC_URL='https://...' node server.js
```

Run it under a process manager (systemd or pm2) and behind an HTTPS reverse proxy.

### Settings

| Variable | Purpose |
|---|---|
| `NODE_ENV=production` | **Required for the live site.** No sample data, no simulated checkout, secure cookies |
| `ADMIN_USERNAME` | First administrator's username (default `admin`). Used only on the very first start |
| `ADMIN_PASSWORD` | First administrator's password, at least 10 characters. Required on the first start |
| `PUBLIC_URL` | The site's address, e.g. `https://www.oakridgeacademy.edu.ng` (used for Paystack and receipt QR codes) |
| `PAYSTACK_SECRET_KEY` | Turns on online fee payment. Without it, students see their balance and are told to pay at the Bursary |
| `DATA_DIR` | Where the database and uploads are kept (default `./data`; `/data` in Docker) |
| `PORT` | Port to listen on (default 3000) |
| `TRUST_PROXY`, `COOKIE_SECURE` | On by default in production; set to `0` only if not behind an HTTPS proxy |

`.env.example` lists them. Keep real values in the host's environment settings, never in the repository.

## Running the school day to day

- **Admissions**: review applications (passport and report card are viewable by admins only), set the status,
  exam date and a note for the parent. Admitted applicants can download their letter from the status page.
  **Enroll as student** creates their Student ID and a portal password to give the parent.
- **Students**: add returning students, edit class or boarding status, reset forgotten portal passwords.
- **Fees & Payments**: fee schedule, each student's balance per term, all transactions, and **Record offline
  payment** for bank transfers, cash or POS.
- **Results**: enter CA (0–40) and exam (0–60) scores, attendance and comments; publish when ready.
- **Result PINs**: generate scratch card PINs for a term and download them as CSV for printing. Each PIN locks to
  the first student who uses it and works only for its own term and session.
- **News**: post announcements to the home page.
- **Settings**: academic session and term, school contact details, backup download, your password, administrators.

## Backups

**Settings → Download backup** gives a complete copy of the database (applications, students, payments, results,
PINs, news, admins). It doesn't include uploaded passport photos and report cards; turn on the hosting provider's
disk snapshots for those (Render takes daily disk snapshots automatically).

## Security notes

- Passwords are hashed with scrypt. Admin and student logins, PIN checks and status lookups are rate-limited.
- Uploaded documents are only served to signed-in admins.
- Admission status needs the date of birth as well as the Application Number, because application numbers are
  sequential and easy to guess.
- Paystack payments are verified server-side (amount and currency) before they count, and webhooks are signature-checked.
- Flutterwave is not integrated; Paystack is the only online gateway.

## Development

```bash
cd oakridge
npm install
npm start
```

Without `NODE_ENV=production` the site loads sample records for testing, and payments use a simulated checkout:

| What | Value |
|---|---|
| Admin | `admin` / `Oakridge@2026` |
| Student | Chinedu Okafor, `OAK/24/0108`, password `student123` |
| Result PIN | `8849-2019-4432` (First Term, 2026/2027) |
| Applications | `OAK-2026-0041` (DOB `2014-05-12`), `OAK-2026-0042` (DOB `2011-09-03`, admitted) |

Use a separate `DATA_DIR` for development so sample records never reach the live database.

```bash
npm test
```

Runs the end-to-end checks for both development and production behaviour.
