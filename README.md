# Success Kids Centre LMS

A branded React + Vite + Supabase LMS for Success Kids Centre. Includes the public course website, parent/student registration and login, student and admin dashboards, manual payment verification, private proof storage, server-graded timed quizzes and downloadable PDF payment receipts.

## Important status

This is a development starter, not a finished audited production system. You must connect your own Supabase project, run the migrations, configure email, create the first administrator, add real course data and test permissions before inviting families. The UI currently provides functional registration/login, course catalogue, student payment submission and admin payment approval. The quiz engine now supports admin quiz creation, multiple-choice and short-answer questions, publishing, enrolled-student access, server-side grading, timed attempts, pass marks and attempt limits. Approved payments now include downloadable A5 landscape PDF receipts. Course/lesson authoring, notification delivery and advanced reporting still need further expansion.

## Requirements

- Node.js LTS (18.18+ or 20+ recommended)
- npm
- Supabase project
- GitHub account (for deployment)

## 1. Install and run locally

```bash
npm install
cp .env.example .env
```

Open `.env` and set:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY
```

Use the Supabase **publishable key** (or legacy anon key) only. Never put the service-role key or database password in Vite, browser code, GitHub or `.env` values prefixed with `VITE_`.

Then run:

```bash
npm run dev
```

Open the local URL printed by Vite (usually http://localhost:5173).

## 2. Create Supabase schema

In Supabase Dashboard → SQL Editor, run these files in order:

1. `supabase/migrations/001_initial_schema.sql`
2. `supabase/migrations/002_payment_workflows.sql`
3. `supabase/migrations/003_quiz_engine_and_receipts.sql`

The first migration creates the core tables, signup trigger, RLS and role helper functions. The second creates secure payment approval/rejection functions and the private `payment-proofs` bucket. The third adds server-timed quiz sessions, grading RPCs, attempt limits and answer-key protection.

Enable Authentication → Providers → Email. Configure your Site URL and allowed redirect URLs after local and production URLs are known. Email confirmation can remain enabled; users may need to verify their address before signing in.

## 3. Create the first administrator

1. Register your own account through the website.
2. Verify the email if confirmation is enabled.
3. In Supabase SQL Editor, run the following, replacing the email with the exact administrator email you registered:

```sql
update public.profiles
set role = 'super_admin', account_status = 'active'
where email = 'YOUR_ADMIN_EMAIL';
```

Check that exactly one row was updated. Do not expose administrator registration publicly. Admin privileges are assigned manually by an existing project owner through the trusted Supabase SQL Editor.

## 4. Add starter courses

Run this optional SQL after the schema migration:

```sql
insert into public.courses(title,description,subject,level,course_type,monthly_price,individual_price,is_published)
values
('Mathematics — Standard 5','Build confidence in numbers, fractions, measurement and problem solving.','Mathematics','Standard 5','both',50,15,true),
('Sejarah — Standard 5','Explore Malaysian history through clear lessons, activities and revision.','Sejarah','Standard 5','both',50,15,true),
('Mathematics — Standard 6','Strengthen core mathematical skills and prepare for secondary learning.','Mathematics','Standard 6','both',55,18,true);
```

These are example prices only. Change them to your confirmed tuition fees before publishing.

## 5. Manual payment workflow

- Student selects a published course and monthly or individual purchase.
- Student uploads a transfer proof (max 5 MB; JPEG, PNG, WebP or PDF) to the private bucket and submits a pending payment.
- Admin reviews the payment in Admin → Payments.
- Approve calls the protected `approve_payment` database function. It marks the payment approved, creates/activates the enrolment and generates a receipt number.
- Reject records a reason and leaves access inactive.

After approval, a receipt number is created and the student/admin payment history provides an A5 landscape PDF download. The PDF is generated in the browser from the protected receipt record; the receipt data remains in Supabase. The stored proof path is private; do not make the bucket public.

## 6. Quiz engine

- Admin → Quizzes: create a quiz, select a course, set duration, pass mark and maximum attempts.
- Add multiple-choice or short-answer questions and marks. For multiple-choice questions, the correct answer must exactly match one of the choices.
- Publish only after adding questions.
- Student → Quizzes: students with active course access can start, answer and submit a timed quiz.
- Grading happens in PostgreSQL via RPC; the answer key is not exposed to the student browser. Attempts, score, percentage and pass/fail are stored.
- The server records quiz start time and enforces expiry and attempt limits.

## 7. PDF receipts

- Admin approval creates a unique receipt number.
- Student → Payments and Admin → Payments show a PDF receipt action for approved payments.
- The downloadable receipt is A5 landscape and includes the student, course, payment reference, amount, receipt number and issue date.
- PDF generation uses jsPDF in the browser.

## 8. Deploy to Vercel

1. Push this folder to a new GitHub repository.
2. Import the repository into Vercel.
3. Framework preset: Vite; Build command: `npm run build`; Output directory: `dist`.
4. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Vercel Environment Variables.
5. Deploy, then add the deployed domain to Supabase Authentication URL configuration.

## Security notes before launch

- RLS is enabled on application tables. Test as anonymous, pending student, active student and admin accounts.
- The `profiles` role/status trigger prevents a user from promoting themselves.
- Never ship the Supabase service-role key to the browser.
- The payment proof bucket is private. Review storage policies if you change the folder structure.
- Add rate limiting/abuse protection, backups, monitoring, privacy notice and consent before real student use.
- As the platform is for children, collect only necessary information and obtain parent/guardian consent. Do not publish student details or class links publicly.
- Have a qualified developer/security reviewer audit the policies and payment process before production use.

## Folder structure

```text
src/
  App.jsx                 React routes, pages and workflows
  styles.css              Responsive navy/gold brand styling
  lib/supabase.js         Supabase client
  features/QuizCenter.jsx Quiz authoring, timed student quiz and results
  features/ReceiptDownload.jsx A5 landscape PDF receipt generation
  main.jsx                App entry point
public/logo.webp          Supplied Success Kids Centre logo
supabase/migrations/      Database schema, payments, quiz engine and receipt workflows
```
