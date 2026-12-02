-- Chapter Lead, City Lead, Drive Coordinator, and custom roles with Drive
-- Creation granted were seeded with opportunities:write + opportunities:read
-- (0018) and hours:update + hours:read, without opportunities:update or
-- hours:write. Youth Republic's update-opportunity checks opportunities:update
-- and bulk-assign-hours checks hours:write, which caused 403 forbidden when
-- leads uploaded a cover image, edited a drive, or bulk-assigned hours.

insert into role_permissions (role_id, permission_id)
select distinct rp.role_id, p_update.id
from role_permissions rp
join permissions p_write
  on p_write.id = rp.permission_id
join permissions p_update
  on p_update.module_id = p_write.module_id
 and p_update.resource = 'opportunities'
 and p_update.action = 'update'
where p_write.resource = 'opportunities'
  and p_write.action = 'write'
on conflict (role_id, permission_id) do nothing;

insert into role_permissions (role_id, permission_id)
select distinct rp.role_id, p_write.id
from role_permissions rp
join permissions p_update
  on p_update.id = rp.permission_id
join permissions p_write
  on p_write.module_id = p_update.module_id
 and p_write.resource = 'hours'
 and p_write.action = 'write'
where p_update.resource = 'hours'
  and p_update.action = 'update'
on conflict (role_id, permission_id) do nothing;

-- Keep newly seeded organizations aligned with the backfilled permissions.
create or replace function seed_youth_republic_system_roles(p_org_id uuid, p_module_id uuid)
returns void as $$
begin
  perform seed_youth_republic_system_role(p_org_id, p_module_id, 'Super Admin',
    'Full platform control and unconstrained administrative privileges across all operational modules.',
    array['opportunities:write','opportunities:read','opportunities:update','opportunities:delete','noticeboard:write','noticeboard:read','applications:update','applications:read','applications:write','hours:update','hours:read','hours:write','team:write','members:write','members:read','roles:write','roles:read','inquiries:write','inquiries:read','chapters:write','chapters:read','chapters:update','chapters:delete','volunteers:read','volunteers:update','admin_action_log:read','export:read']);

  perform seed_youth_republic_system_role(p_org_id, p_module_id, 'Org Admin',
    'Full operational permissions and organization-wide team governance.',
    array['opportunities:write','opportunities:read','opportunities:update','noticeboard:write','noticeboard:read','applications:update','applications:read','hours:update','hours:read','hours:write','team:write','members:write','members:read','roles:read','inquiries:read','chapters:write','chapters:read','volunteers:read','admin_action_log:read']);

  perform seed_youth_republic_system_role(p_org_id, p_module_id, 'Chapter Lead',
    'Oversees local chapter operations, drive execution, applicant selection, hours verification, and chapter roster governance.',
    array['opportunities:write','opportunities:read','opportunities:update','noticeboard:write','noticeboard:read','applications:update','applications:read','hours:update','hours:read','hours:write','chapters:write','chapters:read']);

  perform seed_youth_republic_system_role(p_org_id, p_module_id, 'City Lead',
    'Oversees multi-chapter regional operations, drive execution, applicant selection, hours verification, and chapter roster governance.',
    array['opportunities:write','opportunities:read','opportunities:update','noticeboard:write','noticeboard:read','applications:update','applications:read','hours:update','hours:read','hours:write','chapters:write','chapters:read']);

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
