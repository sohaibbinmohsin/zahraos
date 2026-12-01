// Who may approve logged hours.
//
// Catalog role names are "Super Admin", "City Lead", and "Chapter Lead".
// Super Admin is also the staff_org_roles.org_tier value "super_admin".
// Platform Owner is staff.platform_owner, not a catalog role.
// A volunteer who logs hours under a chapter and holds none of those is
// approved by the City Lead. No separate role key is stored for them.
//
// The highest role the logger holds picks the approver:
//   platform owner  → nobody (the chain stops; they cannot approve themselves)
//   Super Admin     → Platform Owner
//   City Lead       → Super Admin
//   Chapter Lead, or a volunteer with none of these → City Lead of that city

export const ROLE_SUPER_ADMIN = "Super Admin";
export const ROLE_CITY_LEAD = "City Lead";
export const ROLE_CHAPTER_LEAD = "Chapter Lead";
export const ORG_TIER_SUPER_ADMIN = "super_admin";

export type ChainRole =
  | "platform_owner"
  | typeof ROLE_SUPER_ADMIN
  | typeof ROLE_CITY_LEAD
  | typeof ROLE_CHAPTER_LEAD;

export interface ApprovalPerson {
  email: string | null;
  platformOwner: boolean;
  orgTier: string | null;
  roleNames: string[];
  /** null means every city (org-wide City Lead). An empty list covers none. */
  cityLeadCities: string[] | null;
}

export interface StaffApprovalRow {
  id: string;
  email: string | null;
  platformOwner: boolean;
  status: string;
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

export function highestChainRole(person: {
  platformOwner: boolean;
  orgTier: string | null;
  roleNames: readonly string[];
}): ChainRole | null {
  if (person.platformOwner) return "platform_owner";
  if (person.orgTier === ORG_TIER_SUPER_ADMIN || person.roleNames.includes(ROLE_SUPER_ADMIN)) {
    return ROLE_SUPER_ADMIN;
  }
  if (person.roleNames.includes(ROLE_CITY_LEAD)) return ROLE_CITY_LEAD;
  if (person.roleNames.includes(ROLE_CHAPTER_LEAD)) return ROLE_CHAPTER_LEAD;
  return null;
}

export function requiredApprover(logger: ChainRole | null): ChainRole | null {
  if (logger === "platform_owner") return null;
  if (logger === ROLE_SUPER_ADMIN) return "platform_owner";
  if (logger === ROLE_CITY_LEAD) return ROLE_SUPER_ADMIN;
  return ROLE_CITY_LEAD;
}

export function holdsApproverRole(
  caller: ApprovalPerson,
  required: ChainRole,
  hourCity: string | null,
): boolean {
  if (required === "platform_owner") return caller.platformOwner;
  if (required === ROLE_SUPER_ADMIN) {
    return caller.orgTier === ORG_TIER_SUPER_ADMIN || caller.roleNames.includes(ROLE_SUPER_ADMIN);
  }
  if (required !== ROLE_CITY_LEAD) return false;
  if (!caller.roleNames.includes(ROLE_CITY_LEAD)) return false;
  if (caller.cityLeadCities === null) return true;
  const city = normalizeCity(hourCity);
  if (!city) return false;
  return caller.cityLeadCities.some((entry) => normalizeCity(entry) === city);
}

export function canApproveLoggedHours(
  caller: ApprovalPerson,
  logger: ApprovalPerson,
  hourCity: string | null,
): boolean {
  const callerEmail = normalizeEmail(caller.email);
  const loggerEmail = normalizeEmail(logger.email);
  if (!callerEmail || !loggerEmail) return false;
  if (callerEmail === loggerEmail) return false;
  const required = requiredApprover(highestChainRole(logger));
  if (!required) return false;
  return holdsApproverRole(caller, required, hourCity);
}

export function resolveHourCity(input: {
  chapterCity: string | null;
  opportunityCity: string | null;
  volunteerCity: string | null;
}): string | null {
  const chapter = input.chapterCity?.trim();
  if (chapter) return chapter;
  const opportunity = input.opportunityCity?.trim();
  if (opportunity && !opportunity.includes(",")) return opportunity;
  const volunteer = input.volunteerCity?.trim();
  return volunteer || null;
}

export function volunteerLogger(email: string | null): ApprovalPerson {
  return {
    email,
    platformOwner: false,
    orgTier: null,
    roleNames: [],
    cityLeadCities: [],
  };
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

  const cityLeadRoleIds = new Set(roles.filter((role) => role.name === ROLE_CITY_LEAD).map((role) => role.id));
  const cityLeadAssignments = mine.filter((row) => cityLeadRoleIds.has(row.roleId));
  let cityLeadCities: string[] | null = [];
  if (cityLeadAssignments.some((row) => row.scopeKind === "org_wide")) {
    cityLeadCities = null;
  } else {
    const chapterCity = new Map(chapters.map((chapter) => [chapter.id, chapter.city]));
    const cities: string[] = [];
    for (const row of cityLeadAssignments) {
      if (!row.chapterId) continue;
      const city = chapterCity.get(row.chapterId)?.trim();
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
    cityLeadCities,
  };
}
