# Go-live checklist

- [ ] Create Supabase project in Singapore region (if available).
- [ ] Run `001_initial_schema.sql` then `002_payment_workflows.sql`.
- [ ] Enable Supabase Email authentication and configure redirect URLs.
- [ ] Set `.env` values locally; never commit `.env`.
- [ ] Register centre owner account and run `ADMIN_BOOTSTRAP.sql` with the exact email.
- [ ] Verify the owner profile has `super_admin` and `active` status.
- [ ] Insert and confirm actual course names, levels and prices.
- [ ] Test registration, email confirmation and pending account state.
- [ ] Activate a test student account from Admin → Students.
- [ ] Test payment proof upload, pending review, approval, enrolment and receipt number.
- [ ] Test rejection and ensure rejected payments do not unlock lessons.
- [ ] Test as anonymous visitor, pending student, active student and admin.
- [ ] Review privacy notice, parental consent, retention and backup policies.
- [ ] Deploy to Vercel and configure Supabase Site URL / redirect allowlist.
- [ ] Perform security review before real student data is entered.

- [ ] Run migration `003_quiz_engine_and_receipts.sql` after migrations 001 and 002.
- [ ] Confirm quiz question answer keys are only readable by admins; student quiz content is fetched through the safe RPC.
- [ ] Create a draft quiz, add multiple-choice and short-answer questions, then publish.
- [ ] Test student timer, server-side grading, attempt limit and pass/fail status.
- [ ] Approve a test payment and download its A5 PDF receipt as student and admin.
- [ ] Verify receipt download is unavailable for pending/rejected payments.
