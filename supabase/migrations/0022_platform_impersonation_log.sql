-- Platform-owner "View as" audit.
--
-- admin_audit_log.organization_id is NOT NULL and every row belongs to one
-- organization. Viewing as a staff account is a platform action: the actor
-- may have no single organization, and the same log has to record the exit
-- even when the target is not in the actor's current org. This table is the
-- platform-level record. It stores no passwords, tokens, or secrets.

create table platform_impersonation_log (
  id uuid primary key default gen_random_uuid(),
  actor_staff_id uuid not null references staff(id),
  target_staff_id uuid not null references staff(id),
  reason text not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  expires_at timestamptz not null,
  ip text,
  user_agent text,
  constraint platform_impersonation_reason_not_blank check (char_length(btrim(reason)) > 0),
  constraint platform_impersonation_expires_after_start check (expires_at > started_at),
  constraint platform_impersonation_not_self check (actor_staff_id <> target_staff_id)
);

create index platform_impersonation_log_actor_open_idx
  on platform_impersonation_log (actor_staff_id, expires_at)
  where ended_at is null;

create index platform_impersonation_log_target_idx
  on platform_impersonation_log (target_staff_id, started_at desc);

alter table platform_impersonation_log enable row level security;

-- Platform owners can read the log. There is no insert/update/delete policy:
-- only the service role used by start-impersonation and end-impersonation writes.
create policy platform_impersonation_log_select on platform_impersonation_log
  for select using (is_platform_owner());

-- True while the signed-in auth user has a view-as session that has not been
-- exited and has not passed its hard expiry. Used by RLS write policies so a
-- direct PostgREST update cannot slip past the Edge Function guard.
create or replace function has_active_impersonation()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from platform_impersonation_log l
    join staff s on s.id = l.actor_staff_id
    where s.auth_user_id = auth.uid()
      and l.ended_at is null
      and l.expires_at > now()
  );
$$;

revoke all on function public.has_active_impersonation() from public;
grant execute on function public.has_active_impersonation() to anon, authenticated;

drop policy if exists partner_inquiries_update on partner_inquiries;
create policy partner_inquiries_update on partner_inquiries
  for update using (
    staff_has_org_permission(organization_id, 'inquiries', 'write')
    and not has_active_impersonation()
  );

drop policy if exists partner_inquiries_delete on partner_inquiries;
create policy partner_inquiries_delete on partner_inquiries
  for delete using (
    staff_has_org_permission(organization_id, 'inquiries', 'write')
    and not has_active_impersonation()
  );

drop policy if exists "org admins write their org logo" on storage.objects;
create policy "org admins write their org logo"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'org-logos'
    and is_org_admin_or_above((storage.foldername(name))[1]::uuid)
    and not has_active_impersonation()
  );

drop policy if exists "org admins update their org logo" on storage.objects;
create policy "org admins update their org logo"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'org-logos'
    and is_org_admin_or_above((storage.foldername(name))[1]::uuid)
    and not has_active_impersonation()
  )
  with check (
    bucket_id = 'org-logos'
    and is_org_admin_or_above((storage.foldername(name))[1]::uuid)
    and not has_active_impersonation()
  );

drop policy if exists "org admins delete their org logo" on storage.objects;
create policy "org admins delete their org logo"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'org-logos'
    and is_org_admin_or_above((storage.foldername(name))[1]::uuid)
    and not has_active_impersonation()
  );
