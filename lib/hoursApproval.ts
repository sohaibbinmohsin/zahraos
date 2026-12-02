// Who may approve logged hours. A person may approve anyone below them:
//
//   Platform Owner
//   Super Admin          ("Super Admin", or staff_org_roles.org_tier "super_admin")
//   Org Admin            ("Org Admin" on the youth-republic module, or org_tier "admin"
//                         when that person also has youth-republic module access)
//   City Lead            ("City Lead", limited to that city)
//   Chapter Lead         ("Chapter Lead", limited to that chapter)
//   everyone else        general volunteers and any other role; they cannot approve hours
//
// A Super Admin can approve an Org Admin, a City Lead, a Chapter Lead, or a
// general volunteer. The same is true for every role above the logger.
// Platform Owner is staff.platform_owner, not a catalog role. Nobody approves a
// Platform Owner's hours, including another Platform Owner. A person never
// approves their own hours. When someone holds more than one of these roles,
// the highest one is the role they approve as.

export const ROLE_SUPER_ADMIN = "Super Admin";
export const ROLE_ORG_ADMIN = "Org Admin";
export const ROLE_CITY_LEAD = "City Lead";
export const ROLE_CHAPTER_LEAD = "Chapter Lead";
export const ORG_TIER_SUPER_ADMIN = "super_admin";
export const ORG_TIER_ADMIN = "admin";
export const MODULE_YOUTH_REPUBLIC = "youth-republic";

export type ChainRole =
  | "platform_owner"
  | typeof ROLE_SUPER_ADMIN
  | typeof ROLE_ORG_ADMIN
  | typeof ROLE_CITY_LEAD
  | typeof ROLE_CHAPTER_LEAD;

export const YOUTH_REPUBLIC_ID_REQUIRED_MESSAGE =
  "Contact an admin to add your Youth Republic id before you can verify hours.";

export interface ApprovalPerson {
  email: string | null;
  platformOwner: boolean;
  orgTier: string | null;
  roleNames: string[];
  hasYouthRepublicAccess: boolean;
  /** Youth Republic volunteer account linked by an account creator. */
  volunteerId: string | null;
  /** null means every city (org-wide City Lead). An empty list covers none. */
  cityLeadCities: string[] | null;
  /** null means every chapter (org-wide Chapter Lead). An empty list covers none. */
  chapterLeadChapters: string[] | null;
}

export interface HourLocation {
  chapterId: string | null;
  city: string | null;
  volunteerId?: string | null;
}

export interface StaffApprovalRow {
  id: string;
  email: string | null;
  platformOwner: boolean;
  status: string;
  volunteerId?: string | null;
}

export interface OrgRoleRow {
  staffId: string;
  orgTier: string | null;
}

export interface AssignmentRow {
  staffId: string;
  roleId: string;
  scopeKind: string;
  chapterId: string | null;
}

export interface RoleNameRow {
  id: string;
  name: string;
  moduleKey: string | null;
}

export interface ChapterCityRow {
  id: string;
  city: string | null;
}

export function normalizeEmail(email: string | null | undefined): string | null {
  const value = email?.trim().toLowerCase();
  return value ? value : null;
}

export function normalizeCity(city: string | null | undefined): string | null {
  const value = city?.trim().toLowerCase();
  return value ? value : null;
}

export function isOrgAdminWithYouthRepublicAccess(person: {
  orgTier: string | null;
  roleNames: readonly string[];
  hasYouthRepublicAccess: boolean;
}): boolean {
  if (!person.hasYouthRepublicAccess) return false;
  return person.orgTier === ORG_TIER_ADMIN || person.roleNames.includes(ROLE_ORG_ADMIN);
}

export function highestChainRole(person: {
  platformOwner: boolean;
  orgTier: string | null;
  roleNames: readonly string[];
  hasYouthRepublicAccess: boolean;
}): ChainRole | null {
  if (person.platformOwner) return "platform_owner";
  if (person.orgTier === ORG_TIER_SUPER_ADMIN || person.roleNames.includes(ROLE_SUPER_ADMIN)) {
    return ROLE_SUPER_ADMIN;
  }
  if (isOrgAdminWithYouthRepublicAccess(person)) return ROLE_ORG_ADMIN;
  if (person.roleNames.includes(ROLE_CITY_LEAD)) return ROLE_CITY_LEAD;
  if (person.roleNames.includes(ROLE_CHAPTER_LEAD)) return ROLE_CHAPTER_LEAD;
  return null;
}

const CHAIN_RANK: Record<ChainRole, number> = {
  platform_owner: 5,
  [ROLE_SUPER_ADMIN]: 4,
  [ROLE_ORG_ADMIN]: 3,
  [ROLE_CITY_LEAD]: 2,
  [ROLE_CHAPTER_LEAD]: 1,
};

export function requiredApprover(logger: ChainRole | null): ChainRole | null {
  if (logger === "platform_owner") return null;
  if (logger === ROLE_SUPER_ADMIN) return "platform_owner";
  if (logger === ROLE_ORG_ADMIN) return ROLE_SUPER_ADMIN;
  if (logger === ROLE_CITY_LEAD) return ROLE_ORG_ADMIN;
  if (logger === ROLE_CHAPTER_LEAD) return ROLE_CITY_LEAD;
  return ROLE_CHAPTER_LEAD;
}

export function holdsApproverRole(
  caller: ApprovalPerson,
  required: ChainRole,
  hour: HourLocation,
): boolean {
  if (required === "platform_owner") return caller.platformOwner;
  if (required === ROLE_SUPER_ADMIN) {
    return caller.orgTier === ORG_TIER_SUPER_ADMIN || caller.roleNames.includes(ROLE_SUPER_ADMIN);
  }
  if (required === ROLE_ORG_ADMIN) return isOrgAdminWithYouthRepublicAccess(caller);
  if (required === ROLE_CITY_LEAD) {
    if (!caller.roleNames.includes(ROLE_CITY_LEAD)) return false;
    if (caller.cityLeadCities === null) return true;
    const city = normalizeCity(hour.city);
    if (!city) return false;
    return caller.cityLeadCities.some((entry) => normalizeCity(entry) === city);
  }
  if (required === ROLE_CHAPTER_LEAD) {
    if (!caller.roleNames.includes(ROLE_CHAPTER_LEAD)) return false;
    if (caller.chapterLeadChapters === null) return true;
    if (!hour.chapterId) return false;
    return caller.chapterLeadChapters.includes(hour.chapterId);
  }
  return false;
}

export function mayVerifyHoursWithoutYouthRepublicId(person: {
  platformOwner: boolean;
  orgTier: string | null;
  roleNames: readonly string[];
}): boolean {
  if (person.platformOwner) return true;
  if (person.orgTier === ORG_TIER_SUPER_ADMIN || person.roleNames.includes(ROLE_SUPER_ADMIN)) return true;
  if (person.orgTier === ORG_TIER_ADMIN || person.roleNames.includes(ROLE_ORG_ADMIN)) return true;
  return false;
}

export function canApproveLoggedHours(
  caller: ApprovalPerson,
  logger: ApprovalPerson,
  hour: HourLocation,
): boolean {
  const callerEmail = normalizeEmail(caller.email);
  const loggerEmail = normalizeEmail(logger.email);
  if (!callerEmail || !loggerEmail) return false;
  if (callerEmail === loggerEmail) return false;
  if (caller.volunteerId && hour.volunteerId && caller.volunteerId === hour.volunteerId) return false;
  const callerRole = highestChainRole(caller);
  const loggerRole = highestChainRole(logger);
  if (!callerRole || CHAIN_RANK[callerRole] <= (loggerRole ? CHAIN_RANK[loggerRole] : 0)) return false;
  return holdsApproverRole(caller, callerRole, hour);
}

export function volunteerLogger(email: string | null): ApprovalPerson {
  return {
    email,
    platformOwner: false,
    orgTier: null,
    roleNames: [],
    hasYouthRepublicAccess: false,
    volunteerId: null,
    cityLeadCities: [],
    chapterLeadChapters: [],
  };
}

function scopedChapterIds(assignments: readonly AssignmentRow[], roleIds: ReadonlySet<string>): string[] | null {
  const mine = assignments.filter((row) => roleIds.has(row.roleId));
  if (mine.some((row) => row.scopeKind === "org_wide")) return null;
  const ids: string[] = [];
  for (const row of mine) {
    if (!row.chapterId || ids.includes(row.chapterId)) continue;
    ids.push(row.chapterId);
  }
  return ids;
}

export function approvalPersonFromRecords(
  staff: StaffApprovalRow,
  orgRoles: readonly OrgRoleRow[],
  assignments: readonly AssignmentRow[],
  roles: readonly RoleNameRow[],
  chapters: readonly ChapterCityRow[],
): ApprovalPerson {
  const email = staff.email;
  if (staff.status !== "active") return volunteerLogger(email);

  const roleNameById = new Map(roles.map((role) => [role.id, role.name]));
  const mine = assignments.filter((row) => row.staffId === staff.id);
  const roleNames = [...new Set(mine.map((row) => roleNameById.get(row.roleId)).filter((name): name is string => Boolean(name)))];
  const orgTier = orgRoles.find((row) => row.staffId === staff.id)?.orgTier ?? null;
  const hasYouthRepublicAccess = mine.some((row) => {
    const role = roles.find((candidate) => candidate.id === row.roleId);
    return role?.moduleKey === MODULE_YOUTH_REPUBLIC;
  });

  const roleIdsNamed = (name: string) => new Set(roles.filter((role) => role.name === name).map((role) => role.id));
  const cityLeadChapters = scopedChapterIds(mine, roleIdsNamed(ROLE_CITY_LEAD));
  const chapterLeadChapters = scopedChapterIds(mine, roleIdsNamed(ROLE_CHAPTER_LEAD));

  let cityLeadCities: string[] | null = [];
  if (cityLeadChapters === null) {
    cityLeadCities = null;
  } else {
    const chapterCity = new Map(chapters.map((chapter) => [chapter.id, chapter.city]));
    const cities: string[] = [];
    for (const chapterId of cityLeadChapters) {
      const city = chapterCity.get(chapterId)?.trim();
      if (!city) continue;
      if (cities.some((entry) => normalizeCity(entry) === normalizeCity(city))) continue;
      cities.push(city);
    }
    cityLeadCities = cities;
  }

  return {
    email,
    platformOwner: staff.platformOwner,
    orgTier,
    roleNames,
    hasYouthRepublicAccess,
    volunteerId: staff.volunteerId ?? null,
    cityLeadCities,
    chapterLeadChapters,
  };
}
