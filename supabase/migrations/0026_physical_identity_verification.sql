-- Migration 0026: Add physical identity verification permission (identity:verify_physical)
-- and grant it to Super Admin, Org Admin, City Lead, and Chapter Lead roles in
-- the youth-republic module.

-- 1. Allow 'verify_physical' on permissions.action (0005 only allowed read/write/update/delete)
alter table permissions
  drop constraint if exists permissions_action_check;

alter table permissions
  add constraint permissions_action_check
  check (action in ('read', 'write', 'update', 'delete', 'verify_physical'));

-- 2. Seed identity:verify_physical permission for youth-republic module
insert into permissions (module_id, resource, action)
select m.id, 'identity', 'verify_physical'
from modules m
where m.key = 'youth-republic'
on conflict (module_id, resource, action) do nothing;

-- 3. Backfill existing Super Admin, Org Admin, City Lead, and Chapter Lead roles
insert into role_permissions (role_id, permission_id)
select r.id, p.id
from roles r
join modules m on m.id = r.module_id and m.key = 'youth-republic'
join permissions p
  on p.module_id = m.id
 and p.resource = 'identity'
 and p.action = 'verify_physical'
where r.name in ('Super Admin', 'Org Admin', 'City Lead', 'Chapter Lead')
on conflict (role_id, permission_id) do nothing;

-- 4. Keep newly seeded organizations aligned with the new permission
create or replace function seed_youth_republic_system_roles(p_org_id uuid, p_module_id uuid)
returns void as $$
begin
  perform seed_youth_republic_system_role(p_org_id, p_module_id, 'Super Admin',
    'Full platform control and unconstrained administrative privileges across all operational modules.',
    array['opportunities:write','opportunities:read','opportunities:update','opportunities:delete','noticeboard:write','noticeboard:read','applications:update','applications:read','applications:write','hours:update','hours:read','hours:write','team:write','members:write','members:read','roles:write','roles:read','inquiries:write','inquiries:read','chapters:write','chapters:read','chapters:update','chapters:delete','volunteers:read','volunteers:update','identity:verify_physical','admin_action_log:read','export:read']);

  perform seed_youth_republic_system_role(p_org_id, p_module_id, 'Org Admin',
    'Full operational permissions and organization-wide team governance.',
    array['opportunities:write','opportunities:read','opportunities:update','noticeboard:write','noticeboard:read','applications:update','applications:read','hours:update','hours:read','hours:write','team:write','members:write','members:read','roles:read','inquiries:read','chapters:write','chapters:read','volunteers:read','identity:verify_physical','admin_action_log:read']);

  perform seed_youth_republic_system_role(p_org_id, p_module_id, 'Chapter Lead',
    'Oversees local chapter operations, drive execution, applicant selection, hours verification, and chapter roster governance.',
    array['opportunities:write','opportunities:read','opportunities:update','noticeboard:write','noticeboard:read','applications:update','applications:read','hours:update','hours:read','hours:write','chapters:write','chapters:read','identity:verify_physical']);

  perform seed_youth_republic_system_role(p_org_id, p_module_id, 'City Lead',
    'Oversees multi-chapter regional operations, drive execution, applicant selection, hours verification, and chapter roster governance.',
    array['opportunities:write','opportunities:read','opportunities:update','noticeboard:write','noticeboard:read','applications:update','applications:read','hours:update','hours:read','hours:write','chapters:write','chapters:read','identity:verify_physical']);

  perform seed_youth_republic_system_role(p_org_id, p_module_id, 'Drive Coordinator',
    'Manages on-ground drive shifts, volunteer gate attendance, and direct shift hours logging.',
    array['opportunities:write','opportunities:read','opportunities:update','applications:update','applications:read','hours:update','hours:read','hours:write']);

  perform seed_youth_republic_system_role(p_org_id, p_module_id, 'Application Reviewer',
    'Screens and shortlists volunteer applicants, assesses question responses, and assigns candidate statuses.',
    array['applications:update','applications:read']);

  perform seed_youth_republic_system_role(p_org_id, p_module_id, 'Auditor',
    'Read-only compliance officer auditing hours logs, certifications, and operational activity records.',
    array['applications:read','hours:read']);
end;
$$ language plpgsql;
