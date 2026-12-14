# EIN Partner Schools Initiative: website, school portal and admin panel

Built the same way as the Achievers College portal: one Node/Express app, data in Supabase, hosted on Render.

| Part | Address | Who uses it |
|---|---|---|
| Website | `/` | Everyone. The registration and enquiry forms now save to the database. |
| School portal | `/portal/` | Partner schools, with their email address and password |
| Admin panel | `/admin/` | EIN staff, each with their own username and password |

## How it works

1. A school fills in the **registration form** on the website. It gets a reference number (e.g. `EIN-0012`) and is
   asked to pay and send the receipt on WhatsApp, as before.
2. In the **admin panel → Registrations**, an admin opens it and clicks **Approve and create login**. This makes the
   school's portal account (login = the email on the form) and shows a temporary password once, to send to the school.
   Schools can also be added by hand under **Schools → Add school**.
3. On the school's page, the admin adds a row per session/term under **Payments**: amount, paid, outstanding and balance
   (Outstanding can be worked out automatically as amount minus paid), plus an optional note the school sees.
4. Under **Classes**, the admin adds each class with its date, time (Lagos) and link, for **all partner schools** or one school.
5. The school logs in at `/portal/`, chooses its own password the first time, and sees its **next class with the Join button**,
   its current payment figures, its payment history and later classes. A class stays on the dashboard until 3 hours after it starts.

Admins can also see enquiries from the Contact page, reset school and admin passwords, switch off a school's login
without deleting its records, and add other admins.

## Security

- Passwords are hashed (scrypt). Logins are rate-limited. Sessions are HttpOnly cookies.
- Every new login gets a temporary password that must be changed at first sign-in.
- Row Level Security is on for every table **with no policies**, so Supabase's public API keys can't read or change anything.
  Only this app, connecting with the database password, can. Don't add `USING (true)` policies.

## Running it

```
npm install
npm start          # http://localhost:3000, embedded database in ./data with sample data
npm test           # end-to-end test on a throwaway database
```

Development logins: admin `admin` / `EinAdmin@2026` (asks for a new password), sample school `school@example.com` / `School@2026`.

### Live (Render + Supabase)

Environment variables:

| Name | Value |
|---|---|
| `NODE_ENV` | `production` (no sample data; secure cookies) |
| `DATABASE_URL` | Supabase → Connect → **Session pooler** string, with the database password filled in |
| `ADMIN_PASSWORD` | First administrator's password (10+ characters). Used only on the first start, when there's no admin yet. |
| `ADMIN_USERNAME` | Optional, defaults to `admin` |

The tables are created automatically on the first start (`schema.sql`).
