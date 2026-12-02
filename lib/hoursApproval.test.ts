import { describe, expect, it } from "vitest";
import {
  MODULE_YOUTH_REPUBLIC,
  ORG_TIER_ADMIN,
  ORG_TIER_SUPER_ADMIN,
  ROLE_CHAPTER_LEAD,
  ROLE_CITY_LEAD,
  ROLE_ORG_ADMIN,
  ROLE_SUPER_ADMIN,
  approvalPersonFromRecords,
  canApproveLoggedHours,
  highestChainRole,
  mayVerifyHoursWithoutYouthRepublicId,
  requiredApprover,
  volunteerLogger,
  type ApprovalPerson,
  type HourLocation,
} from "./hoursApproval";

const lahore: HourLocation = { chapterId: "ch-lhr", city: "Lahore" };
const karachi: HourLocation = { chapterId: "ch-khi", city: "Karachi" };
const noPlace: HourLocation = { chapterId: null, city: null };

function person(overrides: Partial<ApprovalPerson> = {}): ApprovalPerson {
  return {
    email: "person@youthrepublic.org",
    platformOwner: false,
    orgTier: null,
    roleNames: [],
    hasYouthRepublicAccess: false,
    volunteerId: null,
    cityLeadCities: [],
    chapterLeadChapters: [],
    ...overrides,
  };
}

describe("hours approval hierarchy", () => {
  it("ranks Platform Owner above Super Admin above Org Admin above City Lead above Chapter Lead", () => {
    expect(highestChainRole({
      platformOwner: true,
      orgTier: ORG_TIER_SUPER_ADMIN,
      roleNames: [ROLE_ORG_ADMIN, ROLE_CITY_LEAD],
      hasYouthRepublicAccess: true,
    })).toBe("platform_owner");
    expect(highestChainRole({
      platformOwner: false,
      orgTier: ORG_TIER_SUPER_ADMIN,
      roleNames: [ROLE_ORG_ADMIN, ROLE_CITY_LEAD],
      hasYouthRepublicAccess: true,
    })).toBe(ROLE_SUPER_ADMIN);
    expect(highestChainRole({
      platformOwner: false,
      orgTier: ORG_TIER_ADMIN,
      roleNames: [ROLE_CITY_LEAD, ROLE_CHAPTER_LEAD],
      hasYouthRepublicAccess: true,
    })).toBe(ROLE_ORG_ADMIN);
    expect(highestChainRole({
      platformOwner: false,
      orgTier: ORG_TIER_ADMIN,
      roleNames: [ROLE_ORG_ADMIN],
      hasYouthRepublicAccess: false,
    })).toBeNull();
    expect(highestChainRole({
      platformOwner: false,
      orgTier: null,
      roleNames: [ROLE_CITY_LEAD, ROLE_CHAPTER_LEAD],
      hasYouthRepublicAccess: true,
    })).toBe(ROLE_CITY_LEAD);
    expect(highestChainRole({
      platformOwner: false,
      orgTier: null,
      roleNames: [ROLE_CHAPTER_LEAD, "Drive Coordinator"],
      hasYouthRepublicAccess: true,
    })).toBe(ROLE_CHAPTER_LEAD);
    expect(highestChainRole({
      platformOwner: false,
      orgTier: null,
      roleNames: ["Drive Coordinator", "Auditor"],
      hasYouthRepublicAccess: true,
    })).toBeNull();
  });

  it("names the lowest role that may approve each logger", () => {
    expect(requiredApprover("platform_owner")).toBeNull();
    expect(requiredApprover(ROLE_SUPER_ADMIN)).toBe("platform_owner");
    expect(requiredApprover(ROLE_ORG_ADMIN)).toBe(ROLE_SUPER_ADMIN);
    expect(requiredApprover(ROLE_CITY_LEAD)).toBe(ROLE_ORG_ADMIN);
    expect(requiredApprover(ROLE_CHAPTER_LEAD)).toBe(ROLE_CITY_LEAD);
    expect(requiredApprover(null)).toBe(ROLE_CHAPTER_LEAD);
  });

  it("lets a Chapter Lead approve other roles in their chapter only", () => {
    const chapterLead = person({
      email: "chapter@youthrepublic.org",
      roleNames: [ROLE_CHAPTER_LEAD],
      hasYouthRepublicAccess: true,
      chapterLeadChapters: ["ch-lhr"],
    });
    const volunteer = volunteerLogger("volunteer@youthrepublic.org");
    const coordinator = person({
      email: "drive@youthrepublic.org",
      roleNames: ["Drive Coordinator"],
      hasYouthRepublicAccess: true,
    });

    expect(canApproveLoggedHours(chapterLead, volunteer, lahore)).toBe(true);
    expect(canApproveLoggedHours(chapterLead, coordinator, lahore)).toBe(true);
    expect(canApproveLoggedHours(chapterLead, volunteer, karachi)).toBe(false);
    expect(canApproveLoggedHours(chapterLead, volunteer, noPlace)).toBe(false);
    expect(canApproveLoggedHours(chapterLead, person({ email: "city@youthrepublic.org", roleNames: [ROLE_CITY_LEAD] }), lahore)).toBe(false);
    expect(canApproveLoggedHours(coordinator, volunteer, lahore)).toBe(false);
  });

  it("lets a City Lead approve Chapter Leads in that city only", () => {
    const cityLead = person({
      email: "city@youthrepublic.org",
      roleNames: [ROLE_CITY_LEAD],
      hasYouthRepublicAccess: true,
      cityLeadCities: ["Lahore"],
    });
    const chapterLead = person({ email: "chapter@youthrepublic.org", roleNames: [ROLE_CHAPTER_LEAD] });
    const volunteer = volunteerLogger("volunteer@youthrepublic.org");

    expect(canApproveLoggedHours(cityLead, chapterLead, lahore)).toBe(true);
    expect(canApproveLoggedHours(cityLead, chapterLead, { chapterId: "ch-lhr", city: "lahore" })).toBe(true);
    expect(canApproveLoggedHours(cityLead, chapterLead, karachi)).toBe(false);
    expect(canApproveLoggedHours(cityLead, chapterLead, noPlace)).toBe(false);
    expect(canApproveLoggedHours(cityLead, volunteer, lahore)).toBe(true);
    expect(canApproveLoggedHours(cityLead, volunteer, karachi)).toBe(false);
    expect(canApproveLoggedHours(cityLead, person({ email: "other-city@youthrepublic.org", roleNames: [ROLE_CITY_LEAD] }), lahore)).toBe(false);
  });

  it("lets an Org Admin with Youth Republic access approve City Leads", () => {
    const orgAdmin = person({
      email: "org@youthrepublic.org",
      orgTier: ORG_TIER_ADMIN,
      roleNames: [ROLE_ORG_ADMIN],
      hasYouthRepublicAccess: true,
    });
    const cityLead = person({ email: "city@youthrepublic.org", roleNames: [ROLE_CITY_LEAD, ROLE_CHAPTER_LEAD] });
    const volunteer = volunteerLogger("volunteer@youthrepublic.org");
    const orgAdminWithoutModule = person({
      email: "plain-admin@youthrepublic.org",
      orgTier: ORG_TIER_ADMIN,
      roleNames: [ROLE_ORG_ADMIN],
      hasYouthRepublicAccess: false,
    });

    expect(canApproveLoggedHours(orgAdmin, cityLead, lahore)).toBe(true);
    expect(canApproveLoggedHours(orgAdmin, volunteer, lahore)).toBe(true);
    expect(canApproveLoggedHours(orgAdmin, person({ email: "chapter@youthrepublic.org", roleNames: [ROLE_CHAPTER_LEAD] }), noPlace)).toBe(true);
    expect(canApproveLoggedHours(orgAdminWithoutModule, cityLead, lahore)).toBe(false);
  });

  it("lets a Super Admin approve anyone below, including a Chapter Lead and a general volunteer", () => {
    const superAdmin = person({ email: "super@youthrepublic.org", orgTier: ORG_TIER_SUPER_ADMIN, hasYouthRepublicAccess: true });
    const orgAdmin = person({
      email: "org@youthrepublic.org",
      roleNames: [ROLE_ORG_ADMIN, ROLE_CITY_LEAD],
      hasYouthRepublicAccess: true,
    });
    const cityLead = person({ email: "city@youthrepublic.org", roleNames: [ROLE_CITY_LEAD] });
    const chapterLead = person({ email: "chapter@youthrepublic.org", roleNames: [ROLE_CHAPTER_LEAD] });

    expect(canApproveLoggedHours(superAdmin, orgAdmin, noPlace)).toBe(true);
    expect(canApproveLoggedHours(superAdmin, cityLead, lahore)).toBe(true);
    expect(canApproveLoggedHours(superAdmin, chapterLead, noPlace)).toBe(true);
    expect(canApproveLoggedHours(superAdmin, volunteerLogger("volunteer@youthrepublic.org"), noPlace)).toBe(true);
    expect(canApproveLoggedHours(person({ email: "other@youthrepublic.org", roleNames: [ROLE_SUPER_ADMIN] }), superAdmin, noPlace)).toBe(false);
  });

  it("lets a Platform Owner approve Super Admins and not their own hours", () => {
    const owner = person({ email: "owner@youthrepublic.org", platformOwner: true, roleNames: [ROLE_SUPER_ADMIN] });
    const superAdmin = person({
      email: "super@youthrepublic.org",
      roleNames: [ROLE_SUPER_ADMIN, ROLE_ORG_ADMIN],
      hasYouthRepublicAccess: true,
    });
    const otherOwner = person({ email: "other-owner@youthrepublic.org", platformOwner: true });

    expect(canApproveLoggedHours(owner, superAdmin, noPlace)).toBe(true);
    expect(canApproveLoggedHours(otherOwner, owner, noPlace)).toBe(false);
    expect(canApproveLoggedHours(owner, person({ email: "owner@youthrepublic.org", platformOwner: true }), noPlace)).toBe(false);
    expect(canApproveLoggedHours(owner, volunteerLogger("volunteer@youthrepublic.org"), lahore)).toBe(true);
  });

  it("treats a linked Youth Republic id as the same person even when the emails differ", () => {
    const cityLead = person({
      email: "city@youthrepublic.org",
      roleNames: [ROLE_CITY_LEAD],
      cityLeadCities: ["Lahore"],
      volunteerId: "vol-city",
    });
    const samePerson = volunteerLogger("other-email@youthrepublic.org");
    samePerson.volunteerId = "vol-city";

    expect(canApproveLoggedHours(cityLead, samePerson, { ...lahore, volunteerId: "vol-city" })).toBe(false);
    expect(canApproveLoggedHours(cityLead, volunteerLogger("other@youthrepublic.org"), { ...lahore, volunteerId: "vol-other" })).toBe(true);
  });

  it("lets account creators verify without a Youth Republic id and requires one for everyone below", () => {
    expect(mayVerifyHoursWithoutYouthRepublicId(person({ platformOwner: true }))).toBe(true);
    expect(mayVerifyHoursWithoutYouthRepublicId(person({ orgTier: ORG_TIER_SUPER_ADMIN }))).toBe(true);
    expect(mayVerifyHoursWithoutYouthRepublicId(person({ roleNames: [ROLE_ORG_ADMIN] }))).toBe(true);
    expect(mayVerifyHoursWithoutYouthRepublicId(person({ roleNames: [ROLE_CITY_LEAD] }))).toBe(false);
    expect(mayVerifyHoursWithoutYouthRepublicId(person({ roleNames: [ROLE_CHAPTER_LEAD] }))).toBe(false);
    expect(mayVerifyHoursWithoutYouthRepublicId(person({ roleNames: ["Drive Coordinator"] }))).toBe(false);
  });

  it("hides approval when the logger email is missing or matches the caller", () => {
    const chapterLead = person({
      email: "Chapter@YouthRepublic.org",
      roleNames: [ROLE_CHAPTER_LEAD],
      chapterLeadChapters: null,
    });
    expect(canApproveLoggedHours(chapterLead, volunteerLogger("chapter@youthrepublic.org"), lahore)).toBe(false);
    expect(canApproveLoggedHours(chapterLead, volunteerLogger(null), lahore)).toBe(false);
    expect(canApproveLoggedHours(person({ email: null, roleNames: [ROLE_CHAPTER_LEAD], chapterLeadChapters: null }), volunteerLogger("a@youthrepublic.org"), lahore)).toBe(false);
  });

  it("treats an org-wide Chapter Lead as covering every chapter", () => {
    const lead = person({
      email: "chapter@youthrepublic.org",
      roleNames: [ROLE_CHAPTER_LEAD],
      chapterLeadChapters: null,
    });
    expect(canApproveLoggedHours(lead, volunteerLogger("a@youthrepublic.org"), karachi)).toBe(true);
    expect(canApproveLoggedHours(lead, volunteerLogger("a@youthrepublic.org"), noPlace)).toBe(true);
  });

  it("builds city and chapter coverage from assignments and ignores a deactivated role", () => {
    const chapters = [
      { id: "ch-lhr", city: "Lahore" },
      { id: "ch-khi", city: "Karachi" },
    ];
    const roles = [
      { id: "role-city", name: ROLE_CITY_LEAD, moduleKey: MODULE_YOUTH_REPUBLIC },
      { id: "role-chapter", name: ROLE_CHAPTER_LEAD, moduleKey: MODULE_YOUTH_REPUBLIC },
      { id: "role-org", name: ROLE_ORG_ADMIN, moduleKey: MODULE_YOUTH_REPUBLIC },
      { id: "role-other", name: ROLE_ORG_ADMIN, moduleKey: "other-module" },
    ];
    const active = approvalPersonFromRecords(
      { id: "staff-1", email: "City@YouthRepublic.org", platformOwner: false, status: "active" },
      [{ staffId: "staff-1", orgTier: ORG_TIER_ADMIN }],
      [
        { staffId: "staff-1", roleId: "role-city", scopeKind: "chapter", chapterId: "ch-lhr" },
        { staffId: "staff-1", roleId: "role-city", scopeKind: "chapter", chapterId: "ch-khi" },
        { staffId: "staff-1", roleId: "role-chapter", scopeKind: "chapter", chapterId: "ch-lhr" },
      ],
      roles,
      chapters,
    );
    expect(active.roleNames.sort()).toEqual([ROLE_CHAPTER_LEAD, ROLE_CITY_LEAD].sort());
    expect(active.cityLeadCities).toEqual(["Lahore", "Karachi"]);
    expect(active.chapterLeadChapters).toEqual(["ch-lhr"]);
    expect(active.hasYouthRepublicAccess).toBe(true);
    expect(highestChainRole(active)).toBe(ROLE_ORG_ADMIN);

    const orgWide = approvalPersonFromRecords(
      { id: "staff-1", email: "city@youthrepublic.org", platformOwner: false, status: "active" },
      [],
      [{ staffId: "staff-1", roleId: "role-city", scopeKind: "org_wide", chapterId: null }],
      roles,
      chapters,
    );
    expect(orgWide.cityLeadCities).toBeNull();

    const otherModule = approvalPersonFromRecords(
      { id: "staff-2", email: "other@youthrepublic.org", platformOwner: false, status: "active" },
      [{ staffId: "staff-2", orgTier: ORG_TIER_ADMIN }],
      [{ staffId: "staff-2", roleId: "role-other", scopeKind: "org_wide", chapterId: null }],
      roles,
      chapters,
    );
    expect(otherModule.hasYouthRepublicAccess).toBe(false);
    expect(highestChainRole(otherModule)).toBeNull();

    const deactivated = approvalPersonFromRecords(
      { id: "staff-1", email: "city@youthrepublic.org", platformOwner: true, status: "deactivated" },
      [{ staffId: "staff-1", orgTier: ORG_TIER_SUPER_ADMIN }],
      [{ staffId: "staff-1", roleId: "role-city", scopeKind: "org_wide", chapterId: null }],
      roles,
      chapters,
    );
    expect(deactivated.platformOwner).toBe(false);
    expect(deactivated.roleNames).toEqual([]);
    expect(deactivated.hasYouthRepublicAccess).toBe(false);
  });
});
