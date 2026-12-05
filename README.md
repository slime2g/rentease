# RentEase

RentEase is a property and yearly rent management system for a Ghana-based landlord. The application uses Ghana Cedis (GHS) and the `Africa/Accra` timezone.

## Phase 1 project structure

```text
.
├── index.html
├── package.json
├── vite.config.js
├── .env.example
├── src/
│   ├── App.jsx
│   ├── main.jsx
│   ├── styles.css
│   └── lib/supabase.js
└── supabase/
    └── migrations/202611280001_initial_schema.sql
```

As modules are added, UI will be organized under `src/components`, `src/pages` and `src/features/{properties,rooms,tenants,rent,payments}`. Scheduled notification code belongs in `supabase/functions`.

## Start locally

Requirements: Node.js 20.19+ or 22.12+, npm, and a Supabase project. From the project folder:

```powershell
npm install
Copy-Item .env.example .env.local
npm run dev
```

Put your project URL and publishable key in `.env.local`. Browser-side values are intended to be public; database access is restricted with Row Level Security. Never put a Supabase service-role key, Hubtel credential, or Resend API key in a `VITE_` variable.

## Supabase setup

1. Create a Supabase project and copy its Project URL and publishable key from the project Connect panel.
2. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
3. In Supabase Authentication, create the landlord administrator account directly. Keep public sign-up disabled and provision only the intended administrator.
4. Open the Supabase SQL Editor and run `supabase/migrations/202611280001_initial_schema.sql`.
5. In the SQL Editor, add the corresponding profile row for the administrator's Auth user ID. Example (substitute the real UUID, name and email):

   ```sql
   insert into public.profiles (id, full_name, email)
   values ('AUTH-USER-UUID', 'Landlord', 'landlord@example.com');
   ```

6. Run `supabase/migrations/202611280002_rent_periods_and_payment_status.sql`, `supabase/migrations/202611280003_notifications_and_calendar.sql`, `supabase/migrations/202611280004_cascade_delete_records.sql`, and `supabase/migrations/202611280005_recoverable_trash.sql`, in the SQL Editor, in that order. Migration 004 installs the initial delete function; migration 005 adds a private restore snapshot and admin-only restore/permanent-delete functions.
7. Confirm the initial migration created the four private Storage buckets: `property-images`, `tenant-files`, `agreements`, and `expense-receipts`.

For local Supabase CLI development, run `npx supabase init`, then `npx supabase start`. Link a hosted project with `npx supabase link --project-ref <project-ref>` and apply migrations with `npx supabase db push`.

## Initial data model

The migration creates profiles, properties, rooms, tenants, tenancies, yearly rent periods, payments, notification settings, notification delivery logs, agreements, maintenance, expenses and activity logs. Tenancy history stays separate from tenant records. Each yearly rent period is separate, while partial payments are individual records. A partial unique index prevents two active tenancies in the same room. Money uses `numeric(12,2)` GHS values. Tables and private files are protected by administrator-only RLS policies.

## Phase 2: authentication and dashboard

The app now includes administrator email/password sign-in, email password recovery, a protected dashboard route, responsive desktop/mobile navigation, a profile menu with sign-out, and a persisted light/dark mode toggle. Dashboard figures and charts query Supabase properties, rooms, active tenancies, rent periods, and payments; money is formatted in GHS and dates are displayed in `Africa/Accra`.

The recovery email redirects to `/reset-password`. Add that URL (and your local development URL, such as `http://localhost:5173/**`) to the Supabase Auth URL Configuration allow list. Password reset email delivery must also be configured in Supabase Auth.

## Phase 3: properties, rooms and tenants

Properties support create, edit, archive/restore, search, location filtering, private image uploads and room summaries. Rooms support create/edit, property and status filtering, annual GHS rent, room availability and retained tenancy history. Tenant profiles support registration, editing, private profile photo uploads, search, active/moved-out/archived filters, assignment to a vacant room, yearly tenancy dates, move-out recording, and archive/restore while preserving historical tenancy rows. Database uniqueness and foreign-key constraints remain the final guard against duplicate room numbers and duplicate active room assignments.

## Phase 4: rent periods and payments

Apply `supabase/migrations/202611280002_rent_periods_and_payment_status.sql` after the initial schema migration. It adds each tenancy's payment due date, creates the initial annual rent period for existing and future tenancies, and recalculates rent-period payment status whenever a payment is inserted, edited or deleted. The rent schedule supports due date adjustments and annual renewals while keeping prior rent periods. Payments support manual full or partial records, transaction references, calculated balances, unique receipt numbers, search and date/property filters. Receipts can be printed or saved as PDF from the browser print dialog.

## Phase 5: calendar and notifications

The calendar shows rent due/overdue dates, rent period expiry, tenant move-in/move-out and agreement expiry. The Notifications page lets the administrator configure reminder schedules, save the administrator phone number for SMS, send a manual reminder for an outstanding rent period, and review delivery attempts. Email reminders go to the tenant email saved on that tenant's profile; SMS reminders go to the administrator phone. Missing tenant email addresses are recorded as failed deliveries. Failed deliveries retry daily, up to five attempts.

To deploy automated delivery after applying all three migrations:

1. In Supabase Edge Function Secrets, set `CRON_SECRET` to a long random value. For Resend email, set `EMAIL_PROVIDER=resend`, `RESEND_API_KEY` and `RESEND_FROM_EMAIL`; Resend requires a verified domain to email tenants. For Gmail without a custom domain, create a Google Apps Script project and copy `integrations/google-apps-script/Code.gs` into it. Add `RENTEASE_WEBHOOK_TOKEN` in the Apps Script Project Settings > Script Properties, run `authorizeRentEaseMailer` once to grant Gmail sending permission, and deploy as a Web app that executes as you and allows anyone to access it. Keep the shared token strong and private. Then set `EMAIL_PROVIDER=google_apps_script`, `GOOGLE_APPS_SCRIPT_URL` to the deployed `/exec` URL, and `GOOGLE_APPS_SCRIPT_TOKEN` to the same token in Supabase Edge Function Secrets. Consumer Gmail Apps Script quota is currently 100 recipients per day. Add Hubtel SMS secrets `HUBTEL_CLIENT_ID`, `HUBTEL_CLIENT_SECRET` and `HUBTEL_SENDER_ID` when available; Hubtel's SMS API uses SMS Client ID and Client Secret, not payment API keys. Never put provider credentials in `.env.local`, browser variables, or source control.
2. Deploy the function from this project folder with the Supabase CLI:

   ```powershell
   npx supabase link --project-ref <your-project-ref>
   npx supabase functions deploy rent-reminders
   ```

   The project ref is the subdomain in your Supabase project URL. Do not share your database password or provider keys in chat.
3. In Supabase SQL Editor, store the function URL, publishable key, and the same cron secret in Vault. Substitute your own values locally; never save real credentials in this README:

   ```sql
   select vault.create_secret('https://<project-ref>.supabase.co', 'rentease_project_url');
   select vault.create_secret('<publishable-key>', 'rentease_publishable_key');
   select vault.create_secret('<same-value-as-CRON_SECRET>', 'rentease_cron_secret');
   ```

4. Schedule one daily run at 08:00 UTC (08:00 in Ghana):

   ```sql
   select cron.schedule('rentease-daily-rent-reminders', '0 8 * * *', $$
     select net.http_post(
       url := (select decrypted_secret from vault.decrypted_secrets where name = 'rentease_project_url') || '/functions/v1/rent-reminders',
       headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'rentease_publishable_key'),
         'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'rentease_cron_secret')
       ),
       body := '{"mode":"scheduled"}'::jsonb
     );
   $$);
   ```

SMS and email delivery will report configuration errors until the corresponding provider secrets and administrator contact details are set. Email delivery requires an email address on the tenant's profile. With the Google Apps Script Gmail provider, the tenant receives the message and the landlord's account email is included as a private BCC copy; a custom domain is not required. Resend production sending requires a verified sender domain. Manual reminders also require the Edge Function to be deployed.

## Phase 6: agreements, maintenance, expenses and reports

The Agreements page stores private signed files, downloads them through short-lived signed links, tracks start/expiry dates, and can generate a printable draft with tenancy details and administrator-entered terms. Drafts are clearly marked for review before signing. Maintenance records track property/room, issue, report date, technician, cost, status and completion. Expenses track property costs by category and date and keep optional receipt files in private storage. Financial Reports query actual payments, rent-period balances, expenses, maintenance and room statuses; date/property filters apply to financial activity. Reports print or save as PDF from the browser, and export an Excel-compatible CSV. Deleting a property, room, or tenant moves its dependent accounting/history rows into a private Trash snapshot, removing them from active reports. The Trash page can restore rows with their original IDs; stored files remain available until the Trash item is permanently deleted.

## Phase 7: testing, security and deployment

The project uses Vercel's Vite framework detection and `vercel.json` to support direct links to React Router pages and add baseline browser security headers. In Vercel, import the GitHub repository, select Vite (or keep framework auto-detection), set the build command to `npm run build`, output directory to `dist`, and add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` as Production and Preview environment variables. Do not add Supabase service-role, Hubtel, Resend or cron secrets to Vercel; those belong in Supabase Edge Function secrets/Vault.

Before launch, sign in and check the dashboard, create/edit/delete flows, partial payments and receipts, rent schedule, calendar, agreement file access, maintenance, expenses, reports/CSV export, reminder settings, password reset, sign-out and direct page refresh. Check the navigation, tables, charts, dialogs and forms at narrow phone width, tablet width and desktop width. Use test records and verify report totals after deletes. In the project folder, run `npm run build`, `npm audit --omit=dev`, and `npx supabase db lint --linked` after database changes. The Supabase publishable key is intended for browser use; database and Storage access use RLS policies scoped to admins and each tenant account.

## Phase 8: tenant portal

The tenant portal adds a separate `tenant` Auth role. Apply `supabase/migrations/202612040001_tenant_portal.sql` before deploying the frontend. It links each tenant login to one tenant record, adds tenant-scoped RLS for rent periods, payments, property/room details and maintenance requests, and keeps write access to landlord-managed records restricted to administrators. Tenants can view their balance and payment history and submit maintenance requests; those requests appear in the landlord's Maintenance page. Apply `supabase/migrations/202612050001_rate_limits.sql` to enforce at most five maintenance requests per tenant per hour, three tenant invite emails per tenant per day and fifteen portal invitations per administrator per hour. Supabase Auth also enforces its built-in IP-based sign-in request limit; configure it at Authentication > Rate Limits if you need a different threshold.

Deploy the `tenant-portal-invite` Edge Function after applying both tenant-portal migrations. The landlord opens a tenant record and selects **Invite to tenant portal**. The invite email uses the configured Resend or Google Apps Script provider, and the tenant follows the secure Supabase invite link to choose a password. Ensure the deployed site `/reset-password` URL is included in Supabase Auth's allowed redirect URLs. Public tenant registration is disabled; only landlord-issued invitations create tenant access.
