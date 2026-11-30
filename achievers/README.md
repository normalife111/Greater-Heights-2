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

## Deploying

The app needs Node.js 22.13+ and a **persistent disk** for its database and uploads (`DATA_DIR`). Ordinary static
hosting can't run it.

**Docker (any host):**

```bash
cd achievers
docker build -t achievers .
docker run -d -p 3000:3000 -v achievers-data:/data -e ADMIN_PASSWORD='a-strong-password' achievers
```

**Render (easiest):** the repository's top-level `render.yaml` sets everything up. In Render choose **New → Blueprint**,
pick this repository and branch, and click **Apply**. Render creates the web service (Starter plan, Frankfurt), a 1 GB disk
at `/data`, and a random administrator password. Sign in at `/staff/` with username `admin` and the password shown under
the service's **Environment** tab (`ADMIN_PASSWORD`), then change it in the staff panel (Change password).

Put it behind HTTPS and point the school's domain at it. Parents can only install the portal as an app over HTTPS.

| Variable | Purpose |
|---|---|
| `NODE_ENV=production` | Required on the live site: no sample data, secure cookies |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | First administrator (first start only; password at least 10 characters) |
| `DATA_DIR` | Database and uploads folder (`/data` in Docker) |
| `WHATSAPP_*` | WhatsApp Business alerts (optional, see above) |

**Backups:** School settings → Download backup (administrators). Uploaded signatures live in `DATA_DIR/uploads`;
turn on the host's disk snapshots for those.

## Development

```bash
cd achievers
npm install
npm start
```

Without `NODE_ENV=production`, made-up sample data is loaded:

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

runs the end-to-end checks for every role and the production settings.
