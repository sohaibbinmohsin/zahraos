import {
  approvalPersonFromRecords,
  highestChainRole,
  isOrgAdminWithYouthRepublicAccess,
  normalizeCity,
  normalizeEmail,
  ORG_TIER_ADMIN,
  ROLE_CHAPTER_LEAD,
  ROLE_CITY_LEAD,
  ROLE_ORG_ADMIN,
  ROLE_SUPER_ADMIN,
  type ApprovalPerson,
  type AssignmentRow,
  type ChainRole,
  type ChapterCityRow,
  type OrgRoleRow,
  type RoleNameRow,
  type StaffApprovalRow,
} from "./hoursApproval.ts";

export interface DriveApprovalPerson extends ApprovalPerson {
  staffId: string;
  /** null means org-wide Org Admin. An empty list covers none. */
  orgAdminChapters?: string[] | null;
  /** Defaults to true when omitted. False when staff.status !== "active". */
  isActive?: boolean;
}

export interface DriveLocation {
  chapterId: string | null;
  city: string | null;
}

const DRIVE_CHAIN_RANK: Record<ChainRole, number> = {
  platform_owner: 5,
  [ROLE_SUPER_ADMIN]: 4,
  [ROLE_ORG_ADMIN]: 3,
  [ROLE_CITY_LEAD]: 2,
  [ROLE_CHAPTER_LEAD]: 1,
};

export function canPublishDrivesDirectly(
  person: Omit<DriveApprovalPerson, "staffId">,
): boolean {
  if (person.isActive === false) return false;
  const role = highestChainRole(person);
  if (!role) return false;
  return DRIVE_CHAIN_RANK[role] >= DRIVE_CHAIN_RANK[ROLE_ORG_ADMIN];
}

export function canApproveDrive(
  caller: DriveApprovalPerson,
  submitter: DriveApprovalPerson | null,
  drive: DriveLocation,
): boolean {
  if (caller.isActive === false) return false;

  if (submitter !== null) {
    if (caller.staffId === submitter.staffId) return false;
    const callerEmail = normalizeEmail(caller.email);
    const submitterEmail = normalizeEmail(submitter.email);
    if (callerEmail && submitterEmail && callerEmail === submitterEmail) {
      return false;
    }
  }

  const callerRole = highestChainRole(caller);
  if (!callerRole || DRIVE_CHAIN_RANK[callerRole] < DRIVE_CHAIN_RANK[ROLE_CITY_LEAD]) {
    return false;
  }

  if (submitter === null || submitter.isActive === false) {
    if (DRIVE_CHAIN_RANK[callerRole] < DRIVE_CHAIN_RANK[ROLE_ORG_ADMIN]) {
      return false;
    }
  } else {
    const submitterRole = highestChainRole(submitter);
    const submitterRank = submitterRole ? DRIVE_CHAIN_RANK[submitterRole] : 0;
    if (DRIVE_CHAIN_RANK[callerRole] <= submitterRank) {
      return false;
    }
  }

  if (callerRole === ROLE_ORG_ADMIN) {
    if (!isOrgAdminWithYouthRepublicAccess(caller)) return false;
    if (caller.orgAdminChapters !== undefined && caller.orgAdminChapters !== null) {
      if (!drive.chapterId) return false;
      return caller.orgAdminChapters.includes(drive.chapterId);
    }
    return true;
  }

  if (callerRole === ROLE_CITY_LEAD) {
    if (caller.cityLeadCities === null) return true;
    const city = normalizeCity(drive.city);
    if (!city) return false;
    return caller.cityLeadCities.some((entry) => normalizeCity(entry) === city);
  }

  return true;
}

export function drivePersonFromRecords(
  staff: StaffApprovalRow,
  orgRoles: readonly OrgRoleRow[],
  assignments: readonly AssignmentRow[],
  roles: readonly RoleNameRow[],
  chapters: readonly ChapterCityRow[],
): DriveApprovalPerson {
  const base = approvalPersonFromRecords(staff, orgRoles, assignments, roles, chapters);
  if (staff.status !== "active") {
    return {
      ...base,
      staffId: staff.id,
      orgAdminChapters: [],
      isActive: false,
    };
  }

  let orgAdminChapters: string[] | null = [];
  if (base.orgTier === ORG_TIER_ADMIN && base.hasYouthRepublicAccess) {
    orgAdminChapters = null;
  } else {
    const orgAdminRoleIds = new Set(
      roles.filter((role) => role.name === ROLE_ORG_ADMIN).map((role) => role.id),
    );
    const mine = assignments.filter(
      (row) => row.staffId === staff.id && orgAdminRoleIds.has(row.roleId),
    );
    if (mine.some((row) => row.scopeKind === "org_wide")) {
      orgAdminChapters = null;
    } else {
      const ids: string[] = [];
      for (const row of mine) {
        if (row.chapterId && !ids.includes(row.chapterId)) {
          ids.push(row.chapterId);
        }
      }
      orgAdminChapters = ids;
    }
  }

  return {
    ...base,
    staffId: staff.id,
    orgAdminChapters,
    isActive: true,
  };
}
