-- Run only after registering and verifying your own account.
-- Replace the email below with the exact email used for your account.
update public.profiles
set role = 'super_admin', account_status = 'active'
where email = 'YOUR_ADMIN_EMAIL';

-- Verify the result:
select id, full_name, email, role, account_status
from public.profiles
where email = 'YOUR_ADMIN_EMAIL';
