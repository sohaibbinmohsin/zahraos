-- Chapter Lead was Operations Lead until 0018. That role was seeded with
-- opportunities:write and not opportunities:read (0013, repeated in 0017).
-- 0018 renamed it and attached chapters:read/write only. The replacement seed
-- function grants opportunities:read to new orgs, but existing rows never
-- received it.
--
-- A real chapter lead still opens Drives, because the nav and
-- list-opportunities accept opportunities:write. View-as keeps only :read
-- grants, so stripping that write removed the only drive permission and the
-- Drives item disappeared. Attach the missing read. Write stays in place.

insert into role_permissions (role_id, permission_id)
select distinct rp.role_id, p_read.id
from role_permissions rp
join permissions p_mutate
  on p_mutate.id = rp.permission_id
join permissions p_read
  on p_read.module_id = p_mutate.module_id
 and p_read.resource = p_mutate.resource
 and p_read.action = 'read'
where p_mutate.resource = 'opportunities'
  and p_mutate.action in ('write', 'update', 'delete')
on conflict (role_id, permission_id) do nothing;
