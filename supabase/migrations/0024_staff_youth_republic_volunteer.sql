-- Optional link from a ZahraOS staff member to the Youth Republic volunteer
-- account they log hours on. Email is not that link: one person can have
-- more than one email. Account creators set this. It is not required to
-- create the member.
alter table staff add column youth_republic_volunteer_id uuid;
alter table staff add column youth_republic_volunteer_code text;

-- One active staff member per volunteer. A deactivated row may keep the
-- value without blocking the next member.
create unique index staff_youth_republic_volunteer_id_active_key
  on staff (youth_republic_volunteer_id)
  where youth_republic_volunteer_id is not null and status <> 'deactivated';
