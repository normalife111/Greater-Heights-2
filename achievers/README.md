# Achievers College — Website, Parent Portal and Staff Panel

*The sky is the starting point.*

Three parts, one app:

| Part | Address | Who uses it |
|---|---|---|
| School website | `/` | Everyone: about the school, academics, contact, WhatsApp |
| Parent portal | `/portal/` | Parents, on their phones. Installs to the home screen like an app |
| Staff panel | `/staff/` | School staff, each with their own login and role |

## What it does

**Parents** log in with their phone number and see all their children in one place:
- **Attendance**: today's status, term totals and the full history. They get an alert when their child is marked late, absent, excused or sick.
- **Report cards**: each published term's report sheet, which they can print or save as PDF. They get an alert when it's published.
- **Messages**: notices from the school and two-way conversations with teachers and the office, inside the portal.
- **WhatsApp button**: one tap opens a chat with the school's WhatsApp number.

**Staff** see only what their role needs:

| Role | Can do |
|---|---|
| Administrator | Everything: staff accounts, classes, subjects, settings, pupils, parents, backups |
| Principal / Head teacher | Sees all classes and results, writes the principal's comment, publishes report cards, uploads the signature, messages any parent |
| Exams officer | Sees and corrects all scores, checks report cards before publishing |
| Class teacher | Marks daily attendance, writes comments and behaviour/skills ratings, messages the class's parents |
| Subject teacher | Enters scores for their assigned subjects, messages parents in those classes |
| Front desk | Adds pupils and parents (one at a time or from a spreadsheet), resets parent passwords, messages any parent |

**Results** use the standard breakdown (1st test 20, 2nd test 20, exam 60) and grading
(primary and junior secondary A–F; senior secondary WAEC A1–F9). Report cards include class position, class
average, subject averages/highest/lowest, attendance, behaviour and skills ratings, teacher's and principal's
comments, the principal's signature and next term's start date. Scores lock once results are published.

## Before launch: what the school must provide or check

1. **Principal's signature**: the principal signs on white paper, photographs it, and uploads it under School settings.
   (A signature is never created on the principal's behalf.)
2. **Term dates**: under School settings, set the term start, end and next-term dates. Attendance on report cards counts school days between them.
3. **Classes and subjects**: the system starts with Primary 1–6, JSS 1–3 and SS 1–3 and the standard Nigerian subject lists.
   Rename classes for arms (e.g. "Primary 5A"), untick subjects a class doesn't take, and assign each subject teacher.
4. **Staff accounts**: create a login for every staff member with their roles, and set each class teacher.
5. **Pupils and parents**: import the student list (Pupils → Import from spreadsheet). New parent logins are listed after
   the import with temporary passwords to hand out. Siblings who share a parent phone number share one parent login.
6. **Website text**: review the About and Academics wording on the home page with the school.
7. **Logo**: a crest was designed for the school (`public/img/logo.svg`). Replace it if the school has an official logo.

## WhatsApp Business alerts

Alerts always appear in the parent portal. To also send them on WhatsApp, the school needs:

1. A Meta Business account and a WhatsApp Business phone number on the **WhatsApp Cloud API**
   (the number can't be in use on the normal WhatsApp app at the same time).
2. An approved **message template** (category "Utility") with one variable, for example:
   `Achievers College: {{1}} Open the parent portal for details.` Name it `school_alert`, language English (`en`).
3. A permanent access token and the phone number ID, set as `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID`.

Meta charges per message. Sends and failures are listed under School settings → Parent alerts. This integration
follows Meta's documented API but couldn't be tested here without the school's account; send a test alert after connecting it.

## Database (Supabase)

All school data is stored in a **Supabase** PostgreSQL database (project `achievers-college`, London region).
The tables are defined in `schema.sql`; the app creates any that are missing when it starts.
Every table has Row Level Security switched on with no policies, so Supabase's public API keys can't read or change
anything: only the app, connecting with the database password, can. The principal's signature is stored in the
database too (`uploads` table), so the web server needs no disk of its own.

The app connects with the `DATABASE_URL` environment variable. Get it from the Supabase dashboard:
1. Open the project → **Project Settings → Database → Reset database password**, and save the new password somewhere safe
   (the project was created for you, so you need to set the password once).
2. Click **Connect** at the top of the project, and copy the connection string:
   - **Session pooler** for Render or any normal server;
   - **Transaction pooler** for Vercel.
3. Replace `[YOUR-PASSWORD]` in it with the password from step 1. That's your `DATABASE_URL`.

Without `DATABASE_URL` (development on your computer) the app uses an embedded PostgreSQL stored in `data/`.

**Backups:** Supabase backs up the database daily on paid plans. On any plan, School settings → **Download backup**
saves a full copy of the school's records as a JSON file. Free Supabase projects pause after a week with no activity;
a school using the portal daily keeps it awake, but upgrading to Supabase Pro avoids pauses entirely.

## Deploying the website

The web app can run on **Render** or **Vercel**. Either way it uses the Supabase database above.

**Render:** the repository's top-level `render.yaml` sets everything up. In Render choose **New → Blueprint**, pick this
repository and branch, paste your `DATABASE_URL` (session pooler) when asked, and click **Apply**. It starts on Render's
free plan, which sleeps after 15 minutes without visitors (the next visit takes about a minute to wake it). Switch the
service to Starter (about $7 a month) when the school starts using it every day.

**Vercel:** import the repository, set **Root Directory** to `achievers` and **Framework Preset** to *Other*, and add the
environment variables `DATABASE_URL` (transaction pooler) and `NODE_ENV=production`. `vercel.json` and `api/index.js`
route the app's requests to one serverless function; files in `public/` are served directly. Vercel's free plan is for
non-commercial use, so a school site normally needs Vercel Pro.

**Docker (any host):**

```bash
docker build -t achievers achievers
docker run -d -p 3000:3000 -e NODE_ENV=production -e DATABASE_URL='postgresql://...' achievers
```

Put it behind HTTPS and point the school's domain at it. Parents can only install the portal as an app over HTTPS.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Supabase connection string (see above). Required on the live site |
| `NODE_ENV=production` | Required on the live site: no sample data, secure cookies |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | Only if the database has no administrator yet (first start only) |
| `WHATSAPP_*` | WhatsApp Business alerts (optional, see above) |

## Development

```bash
cd achievers
npm install
npm start
```

Without `NODE_ENV=production` (and without `DATABASE_URL`), an embedded database with made-up sample data is used:

| Login | Username / phone | Password |
|---|---|---|
| Administrator | `admin` | `Achievers@2026` (asks you to change it) |
| Principal | `principal` | `Teacher@2026` |
| Exams officer | `exams` | `Teacher@2026` |
| Class teacher, Primary 6 | `gokon` | `Teacher@2026` |
| Class teacher, JSS 2 | `fojo` | `Teacher@2026` |
| Maths teacher | `imusa` | `Teacher@2026` |
| Front desk | `frontdesk` | `Teacher@2026` |
| Parent with two children | `08030000001` | `Parent@2026` |
| Parent with one child | `08030000002` | `Parent@2026` |

```bash
npm test
```

runs the end-to-end checks for every role and the production settings. Set `DATABASE_URL` to a test PostgreSQL database to run them against a real server instead of the embedded one.
