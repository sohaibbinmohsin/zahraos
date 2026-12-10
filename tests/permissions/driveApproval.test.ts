import { describe, expect, it } from "vitest";
import {
  canApproveDrive,
  canPublishDrivesDirectly,
  drivePersonFromRecords,
  type DriveApprovalPerson,
  type DriveLocation,
} from "@/lib/driveApproval";
import {
  MODULE_YOUTH_REPUBLIC,
  ORG_TIER_ADMIN,
  ORG_TIER_SUPER_ADMIN,
  ROLE_CHAPTER_LEAD,
  ROLE_CITY_LEAD,
  ROLE_ORG_ADMIN,
  ROLE_SUPER_ADMIN,
} from "@/lib/hoursApproval";

const lahoreDrive: DriveLocation = { chapterId: "ch-lhr", city: "Lahore" };
const karachiDrive: DriveLocation = { chapterId: "ch-khi", city: "Karachi" };
const orgWideOnlineDrive: DriveLocation = { chapterId: null, city: null };

function person(overrides: Partial<DriveApprovalPerson> = {}): DriveApprovalPerson {
  return {
    staffId: "staff-default",
    email: "person@youthrepublic.org",
    platformOwner: false,
    orgTier: null,
    roleNames: [],
    hasYouthRepublicAccess: false,
    volunteerId: null,
    cityLeadCities: [],
    chapterLeadChapters: [],
    orgAdminChapters: null,
    isActive: true,
    ...overrides,
  };
}

describe("canPublishDrivesDirectly", () => {
  it("returns true for Platform Owner, Super Admin, and Org Admin with youth-republic access", () => {
    expect(
      canPublishDrivesDirectly(
        person({ platformOwner: true, hasYouthRepublicAccess: false }),
      ),
    ).toBe(true);

    expect(
      canPublishDrivesDirectly(
        person({ orgTier: ORG_TIER_SUPER_ADMIN, hasYouthRepublicAccess: true }),
      ),
    ).toBe(true);

    expect(
      canPublishDrivesDirectly(
        person({ roleNames: [ROLE_SUPER_ADMIN], hasYouthRepublicAccess: false }),
      ),
    ).toBe(true);

    expect(
      canPublishDrivesDirectly(
        person({ orgTier: ORG_TIER_ADMIN, hasYouthRepublicAccess: true }),
      ),
    ).toBe(true);

    expect(
      canPublishDrivesDirectly(
        person({ roleNames: [ROLE_ORG_ADMIN], hasYouthRepublicAccess: true }),
      ),
    ).toBe(true);
  });

  it("returns false for Org Admin without youth-republic access, City Lead, Chapter Lead, Drive Coordinator, and custom roles", () => {
    expect(
      canPublishDrivesDirectly(
        person({ orgTier: ORG_TIER_ADMIN, hasYouthRepublicAccess: false }),
      ),
    ).toBe(false);

    expect(
      canPublishDrivesDirectly(
        person({ roleNames: [ROLE_ORG_ADMIN], hasYouthRepublicAccess: false }),
      ),
    ).toBe(false);

    expect(
      canPublishDrivesDirectly(
        person({ roleNames: [ROLE_CITY_LEAD], hasYouthRepublicAccess: true, cityLeadCities: ["Lahore"] }),
      ),
    ).toBe(false);

    expect(
      canPublishDrivesDirectly(
        person({ roleNames: [ROLE_CHAPTER_LEAD], hasYouthRepublicAccess: true, chapterLeadChapters: ["ch-lhr"] }),
      ),
    ).toBe(false);

    expect(
      canPublishDrivesDirectly(
        person({ roleNames: ["Drive Coordinator"], hasYouthRepublicAccess: true }),
      ),
    ).toBe(false);

    expect(
      canPublishDrivesDirectly(
        person({ roleNames: ["Custom Outreach Role"], hasYouthRepublicAccess: true }),
      ),
    ).toBe(false);
  });
});

describe("canApproveDrive", () => {
  const cityLeadLahore = person({
    staffId: "staff-city-lhr",
    email: "city-lhr@youthrepublic.org",
    roleNames: [ROLE_CITY_LEAD],
    hasYouthRepublicAccess: true,
    cityLeadCities: ["Lahore"],
  });

  const otherCityLeadLahore = person({
    staffId: "staff-city-lhr-2",
    email: "city-lhr-2@youthrepublic.org",
    roleNames: [ROLE_CITY_LEAD],
    hasYouthRepublicAccess: true,
    cityLeadCities: ["Lahore"],
  });

  const chapterLeadLahore = person({
    staffId: "staff-ch-lhr",
    email: "chapter-lhr@youthrepublic.org",
    roleNames: [ROLE_CHAPTER_LEAD],
    hasYouthRepublicAccess: true,
    chapterLeadChapters: ["ch-lhr"],
  });

  const driveCoordinator = person({
    staffId: "staff-dc",
    email: "dc@youthrepublic.org",
    roleNames: ["Drive Coordinator"],
    hasYouthRepublicAccess: true,
  });

  it("lets City Lead approve Chapter Lead and Drive Coordinator in their city, including online drives with chapterId resolved via chapters.city", () => {
    expect(canApproveDrive(cityLeadLahore, chapterLeadLahore, lahoreDrive)).toBe(true);
    expect(canApproveDrive(cityLeadLahore, driveCoordinator, lahoreDrive)).toBe(true);
    expect(
      canApproveDrive(cityLeadLahore, chapterLeadLahore, { chapterId: "ch-lhr", city: "lahore" }),
    ).toBe(true);
    expect(canApproveDrive(cityLeadLahore, chapterLeadLahore, karachiDrive)).toBe(false);
  });

  it("denies City Lead for another City Lead's drive, their own drive, or an org-wide online drive", () => {
    expect(canApproveDrive(cityLeadLahore, otherCityLeadLahore, lahoreDrive)).toBe(false);
    expect(canApproveDrive(cityLeadLahore, cityLeadLahore, lahoreDrive)).toBe(false);
    expect(canApproveDrive(cityLeadLahore, chapterLeadLahore, orgWideOnlineDrive)).toBe(false);
    expect(canApproveDrive(cityLeadLahore, driveCoordinator, orgWideOnlineDrive)).toBe(false);
  });

  it("denies City Lead when submitter is null or deactivated (fail-closed: requires Org Admin+)", () => {
    expect(canApproveDrive(cityLeadLahore, null, lahoreDrive)).toBe(false);
    const deactivatedSubmitter = person({
      staffId: "staff-deactivated",
      email: "old@youthrepublic.org",
      isActive: false,
    });
    expect(canApproveDrive(cityLeadLahore, deactivatedSubmitter, lahoreDrive)).toBe(false);
  });

  it("lets Org Admin, Super Admin, and Platform Owner approve City Lead or lower and missing/deactivated submitters, never self", () => {
    const orgAdmin = person({
      staffId: "staff-org-admin",
      email: "org@youthrepublic.org",
      orgTier: ORG_TIER_ADMIN,
      hasYouthRepublicAccess: true,
      orgAdminChapters: null,
    });
    const superAdmin = person({
      staffId: "staff-super-admin",
      email: "super@youthrepublic.org",
      orgTier: ORG_TIER_SUPER_ADMIN,
      hasYouthRepublicAccess: true,
    });
    const platformOwner = person({
      staffId: "staff-owner",
      email: "owner@youthrepublic.org",
      platformOwner: true,
    });
    const deactivated = person({
      staffId: "staff-deactivated",
      email: "old@youthrepublic.org",
      isActive: false,
    });

    // Org Admin
    expect(canApproveDrive(orgAdmin, cityLeadLahore, lahoreDrive)).toBe(true);
    expect(canApproveDrive(orgAdmin, chapterLeadLahore, orgWideOnlineDrive)).toBe(true);
    expect(canApproveDrive(orgAdmin, null, lahoreDrive)).toBe(true);
    expect(canApproveDrive(orgAdmin, deactivated, orgWideOnlineDrive)).toBe(true);
    expect(canApproveDrive(orgAdmin, orgAdmin, lahoreDrive)).toBe(false);
    expect(canApproveDrive(orgAdmin, superAdmin, lahoreDrive)).toBe(false);

    // Super Admin
    expect(canApproveDrive(superAdmin, orgAdmin, orgWideOnlineDrive)).toBe(true);
    expect(canApproveDrive(superAdmin, cityLeadLahore, lahoreDrive)).toBe(true);
    expect(canApproveDrive(superAdmin, null, orgWideOnlineDrive)).toBe(true);
    expect(canApproveDrive(superAdmin, deactivated, lahoreDrive)).toBe(true);
    expect(canApproveDrive(superAdmin, superAdmin, lahoreDrive)).toBe(false);
    expect(canApproveDrive(superAdmin, platformOwner, lahoreDrive)).toBe(false);

    // Platform Owner
    expect(canApproveDrive(platformOwner, superAdmin, orgWideOnlineDrive)).toBe(true);
    expect(canApproveDrive(platformOwner, null, orgWideOnlineDrive)).toBe(true);
    expect(canApproveDrive(platformOwner, deactivated, lahoreDrive)).toBe(true);
    expect(canApproveDrive(platformOwner, platformOwner, lahoreDrive)).toBe(false);
  });

  it("restricts chapter-scoped Org Admin to their assigned chapters and blocks other chapters / org-wide drives", () => {
    const chapterOrgAdmin = person({
      staffId: "staff-ch-admin",
      email: "ch-admin@youthrepublic.org",
      roleNames: [ROLE_ORG_ADMIN],
      hasYouthRepublicAccess: true,
      orgAdminChapters: ["ch-lhr"],
    });

    expect(canApproveDrive(chapterOrgAdmin, cityLeadLahore, lahoreDrive)).toBe(true);
    expect(canApproveDrive(chapterOrgAdmin, chapterLeadLahore, lahoreDrive)).toBe(true);
    expect(canApproveDrive(chapterOrgAdmin, null, lahoreDrive)).toBe(true);

    // Blocked on other chapters and org-wide drives
    expect(canApproveDrive(chapterOrgAdmin, chapterLeadLahore, karachiDrive)).toBe(false);
    expect(canApproveDrive(chapterOrgAdmin, chapterLeadLahore, orgWideOnlineDrive)).toBe(false);
    expect(canApproveDrive(chapterOrgAdmin, null, orgWideOnlineDrive)).toBe(false);
  });

  it("never lets Chapter Lead or Drive Coordinator approve any drive", () => {
    expect(canApproveDrive(chapterLeadLahore, driveCoordinator, lahoreDrive)).toBe(false);
    expect(canApproveDrive(chapterLeadLahore, null, lahoreDrive)).toBe(false);
    expect(canApproveDrive(driveCoordinator, chapterLeadLahore, lahoreDrive)).toBe(false);
    expect(canApproveDrive(driveCoordinator, null, lahoreDrive)).toBe(false);
  });
});

describe("drivePersonFromRecords", () => {
  const chapters = [
    { id: "ch-lhr", city: "Lahore" },
    { id: "ch-khi", city: "Karachi" },
  ];
  const roles = [
    { id: "role-org", name: ROLE_ORG_ADMIN, moduleKey: MODULE_YOUTH_REPUBLIC },
    { id: "role-city", name: ROLE_CITY_LEAD, moduleKey: MODULE_YOUTH_REPUBLIC },
    { id: "role-chapter", name: ROLE_CHAPTER_LEAD, moduleKey: MODULE_YOUTH_REPUBLIC },
  ];

  it("builds DriveApprovalPerson with staffId, orgAdminChapters, and active status", () => {
    const chAdmin = drivePersonFromRecords(
      { id: "staff-1", email: "ch-admin@yr.org", platformOwner: false, status: "active" },
      [],
      [{ staffId: "staff-1", roleId: "role-org", scopeKind: "chapter", chapterId: "ch-lhr" }],
      roles,
      chapters,
    );
    expect(chAdmin.staffId).toBe("staff-1");
    expect(chAdmin.isActive).toBe(true);
    expect(chAdmin.orgAdminChapters).toEqual(["ch-lhr"]);

    const natAdmin = drivePersonFromRecords(
      { id: "staff-2", email: "nat-admin@yr.org", platformOwner: false, status: "active" },
      [{ staffId: "staff-2", orgTier: ORG_TIER_ADMIN }],
      [{ staffId: "staff-2", roleId: "role-chapter", scopeKind: "chapter", chapterId: "ch-lhr" }],
      roles,
      chapters,
    );
    expect(natAdmin.orgAdminChapters).toBeNull();

    const deactivated = drivePersonFromRecords(
      { id: "staff-3", email: "old@yr.org", platformOwner: false, status: "deactivated" },
      [],
      [{ staffId: "staff-3", roleId: "role-org", scopeKind: "org_wide", chapterId: null }],
      roles,
      chapters,
    );
    expect(deactivated.isActive).toBe(false);
    expect(deactivated.orgAdminChapters).toEqual([]);
  });
});
