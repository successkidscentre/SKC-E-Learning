-- Secure payment approval/rejection. Only active admin profiles may call these RPCs.
create or replace function public.approve_payment(payment_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p public.payments%rowtype; receipt_id uuid; receipt_code text;
begin
 if not public.is_admin() then raise exception 'Not authorised'; end if;
 select * into p from public.payments where id=payment_id for update;
 if not found then raise exception 'Payment not found'; end if;
 if p.payment_status <> 'pending' then raise exception 'Only pending payments can be approved'; end if;
 update public.payments set payment_status='approved', verified_by=(select auth.uid()), verified_at=now() where id=payment_id;
 insert into public.enrollments(student_id,course_id,enrollment_status,access_expires_at)
 values(p.student_id,p.course_id,'active',case when p.payment_type='monthly' then now()+interval '1 month' else null end)
 on conflict(student_id,course_id) do update set enrollment_status='active',access_expires_at=excluded.access_expires_at;
 receipt_code := 'SKC-' || to_char(now(),'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
 insert into public.receipts(payment_id,receipt_number) values(payment_id,receipt_code) returning id into receipt_id;
 return receipt_id;
end; $$;
revoke all on function public.approve_payment(uuid) from public, anon;
grant execute on function public.approve_payment(uuid) to authenticated;

create or replace function public.reject_payment(payment_id uuid, rejection_note text)
returns void language plpgsql security definer set search_path = '' as $$
begin
 if not public.is_admin() then raise exception 'Not authorised'; end if;
 update public.payments set payment_status='rejected',rejection_reason=left(coalesce(rejection_note,'Please contact the centre.'),500),verified_by=(select auth.uid()),verified_at=now()
 where id=payment_id and payment_status='pending';
 if not found then raise exception 'Pending payment not found'; end if;
end; $$;
revoke all on function public.reject_payment(uuid,text) from public, anon;
grant execute on function public.reject_payment(uuid,text) to authenticated;

-- Private storage for bank transfer proofs.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('payment-proofs','payment-proofs',false,5242880,array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict(id) do nothing;
create policy "Students upload own payment proof" on storage.objects for insert to authenticated
with check(bucket_id='payment-proofs' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "Students and admins read payment proof" on storage.objects for select to authenticated
using(bucket_id='payment-proofs' and ((storage.foldername(name))[1]=(select auth.uid())::text or public.is_admin()));
create policy "Admins delete payment proof" on storage.objects for delete to authenticated
using(bucket_id='payment-proofs' and public.is_admin());
