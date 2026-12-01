import { describe, expect, it } from "vitest";
import {
  ORG_TIER_SUPER_ADMIN,
  ROLE_CHAPTER_LEAD,
  ROLE_CITY_LEAD,
  ROLE_SUPER_ADMIN,
  approvalPersonFromRecords,
  canApproveLoggedHours,
  highestChainRole,
  requiredApprover,
  resolveHourCity,
  volunteerLogger,
  type ApprovalPerson,
} from "./hoursApproval";

function person(overrides: Partial<ApprovalPerson> = {}): ApprovalPerson {
  return {
    email: "person@youthrepublic.org",
    platformOwner: false,
    orgTier: null,
    roleNames: [],
    cityLeadCities: [],
    ...overrides,
  };
}

describe("hours approval hierarchy", () => {
  it("ranks platform owner above Super Admin above City Lead above Chapter Lead", () => {
    expect(highestChainRole({
      platformOwner: true,
      orgTier: ORG_TIER_SUPER_ADMIN,
      roleNames: [ROLE_CITY_LEAD, ROLE_CHAPTER_LEAD],
    })).toBe("platform_owner");
    expect(highestChainRole({
      platformOwner: false,
      orgTier: ORG_TIER_SUPER_ADMIN,
      roleNames: [ROLE_CITY_LEAD],
    })).toBe(ROLE_SUPER_ADMIN);
    expect(highestChainRole({
      platformOwner: false,
      orgTier: null,
      roleNames: [ROLE_SUPER_ADMIN, ROLE_CITY_LEAD],
    })).toBe(ROLE_SUPER_ADMIN);
    expect(highestChainRole({
      platformOwner: false,
      orgTier: "admin",
      roleNames: [ROLE_CITY_LEAD, ROLE_CHAPTER_LEAD],
    })).toBe(ROLE_CITY_LEAD);
    expect(highestChainRole({
      platformOwner: false,
      orgTier: null,
      roleNames: [ROLE_CHAPTER_LEAD, "Drive Coordinator"],
    })).toBe(ROLE_CHAPTER_LEAD);
    expect(highestChainRole({
      platformOwner: false,
      orgTier: "admin",
      roleNames: ["Org Admin"],
    })).toBeNull();
  });

  it("sends each logger to the next role up and stops at platform owner", () => {
    expect(requiredApprover("platform_owner")).toBeNull();
    expect(requiredApprover(ROLE_SUPER_ADMIN)).toBe("platform_owner");
    expect(requiredApprover(ROLE_CITY_LEAD)).toBe(ROLE_SUPER_ADMIN);
    expect(requiredApprover(ROLE_CHAPTER_LEAD)).toBe(ROLE_CITY_LEAD);
    expect(requiredApprover(null)).toBe(ROLE_CITY_LEAD);
  });

  it("lets a City Lead approve chapter leads and volunteers in that city only", () => {
    const lahoreLead = person({
      email: "city@youthrepublic.org",
      roleNames: [ROLE_CITY_LEAD],
      cityLeadCities: ["Lahore"],
    });
    const chapterLead = person({ email: "chapter@youthrepublic.org", roleNames: [ROLE_CHAPTER_LEAD] });
    const ambassador = volunteerLogger("ambassador@youthrepublic.org");

    expect(canApproveLoggedHours(lahoreLead, chapterLead, "Lahore")).toBe(true);
    expect(canApproveLoggedHours(lahoreLead, ambassador, "lahore")).toBe(true);
    expect(canApproveLoggedHours(lahoreLead, chapterLead, "Karachi")).toBe(false);
    expect(canApproveLoggedHours(lahoreLead, ambassador, null)).toBe(false);
  });

  it("does not let a City Lead, Chapter Lead, or Super Admin approve outside their step", () => {
    const cityLead = person({ email: "city@youthrepublic.org", roleNames: [ROLE_CITY_LEAD], cityLeadCities: ["Lahore"] });
    const chapterLead = person({ email: "chapter@youthrepublic.org", roleNames: [ROLE_CHAPTER_LEAD] });
    const superAdmin = person({ email: "super@youthrepublic.org", roleNames: [ROLE_SUPER_ADMIN] });
    const owner = person({ email: "owner@youthrepublic.org", platformOwner: true });
    const ambassador = volunteerLogger("ambassador@youthrepublic.org");

    expect(canApproveLoggedHours(chapterLead, ambassador, "Lahore")).toBe(false);
    expect(canApproveLoggedHours(superAdmin, ambassador, "Lahore")).toBe(false);
    expect(canApproveLoggedHours(owner, ambassador, "Lahore")).toBe(false);
    expect(canApproveLoggedHours(cityLead, cityLead, "Lahore")).toBe(false);
    expect(canApproveLoggedHours(chapterLead, chapterLead, "Lahore")).toBe(false);
  });

  it("lets a Super Admin approve City Lead hours and nobody else's", () => {
    const superAdmin = person({ email: "super@youthrepublic.org", orgTier: ORG_TIER_SUPER_ADMIN });
    const otherSuper = person({ email: "other-super@youthrepublic.org", roleNames: [ROLE_SUPER_ADMIN] });
    const cityLead = person({ email: "city@youthrepublic.org", roleNames: [ROLE_CITY_LEAD, ROLE_CHAPTER_LEAD] });
    const ambassador = volunteerLogger("ambassador@youthrepublic.org");

    expect(canApproveLoggedHours(superAdmin, cityLead, "Lahore")).toBe(true);
    expect(canApproveLoggedHours(superAdmin, ambassador, "Lahore")).toBe(false);
    expect(canApproveLoggedHours(otherSuper, superAdmin, null)).toBe(false);
    expect(canApproveLoggedHours(person({ email: "city@youthrepublic.org", roleNames: [ROLE_CITY_LEAD] }), cityLead, "Lahore")).toBe(false);
  });

  it("lets a Platform Owner approve Super Admin hours and not their own", () => {
    const owner = person({ email: "owner@youthrepublic.org", platformOwner: true, roleNames: [ROLE_SUPER_ADMIN] });
    const superAdmin = person({ email: "super@youthrepublic.org", roleNames: [ROLE_SUPER_ADMIN, ROLE_CITY_LEAD] });
    const otherOwner = person({ email: "other-owner@youthrepublic.org", platformOwner: true });

    expect(canApproveLoggedHours(owner, superAdmin, null)).toBe(true);
    expect(canApproveLoggedHours(otherOwner, owner, null)).toBe(false);
    expect(canApproveLoggedHours(owner, person({ email: "owner@youthrepublic.org", platformOwner: true }), null)).toBe(false);
  });

  it("hides approval when the logger email is missing or matches the caller", () => {
    const cityLead = person({
      email: "City@YouthRepublic.org",
      roleNames: [ROLE_CITY_LEAD],
      cityLeadCities: null,
    });
    expect(canApproveLoggedHours(cityLead, volunteerLogger("city@youthrepublic.org"), "Lahore")).toBe(false);
    expect(canApproveLoggedHours(cityLead, volunteerLogger(null), "Lahore")).toBe(false);
    expect(canApproveLoggedHours(person({ email: null, roleNames: [ROLE_CITY_LEAD], cityLeadCities: null }), volunteerLogger("a@youthrepublic.org"), "Lahore")).toBe(false);
  });

  it("treats an org-wide City Lead as covering every city", () => {
    const lead = person({ email: "city@youthrepublic.org", roleNames: [ROLE_CITY_LEAD], cityLeadCities: null });
    expect(canApproveLoggedHours(lead, volunteerLogger("a@youthrepublic.org"), "Quetta")).toBe(true);
  });

  it("prefers the chapter city when placing hours", () => {
    expect(resolveHourCity({
      chapterCity: "Lahore",
      opportunityCity: "Karachi",
      volunteerCity: "Islamabad",
    })).toBe("Lahore");
    expect(resolveHourCity({
      chapterCity: null,
      opportunityCity: "Lahore, Karachi",
      volunteerCity: "Islamabad",
    })).toBe("Islamabad");
    expect(resolveHourCity({
      chapterCity: "  ",
      opportunityCity: "Multan",
      volunteerCity: "Lahore",
    })).toBe("Multan");
  });

  it("builds a City Lead's cities from chapter assignments and ignores a deactivated role", () => {
    const chapters = [
      { id: "ch-lhr", city: "Lahore" },
      { id: "ch-khi", city: "Karachi" },
    ];
    const roles = [
      { id: "role-city", name: ROLE_CITY_LEAD },
      { id: "role-chapter", name: ROLE_CHAPTER_LEAD },
    ];
    const active = approvalPersonFromRecords(
      { id: "staff-1", email: "City@YouthRepublic.org", platformOwner: false, status: "active" },
      [{ staffId: "staff-1", orgTier: "admin" }],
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
    expect(active.orgTier).toBe("admin");

    const orgWide = approvalPersonFromRecords(
      { id: "staff-1", email: "city@youthrepublic.org", platformOwner: false, status: "active" },
      [],
      [{ staffId: "staff-1", roleId: "role-city", scopeKind: "org_wide", chapterId: null }],
      roles,
      chapters,
    );
    expect(orgWide.cityLeadCities).toBeNull();

    const deactivated = approvalPersonFromRecords(
      { id: "staff-1", email: "city@youthrepublic.org", platformOwner: true, status: "deactivated" },
      [{ staffId: "staff-1", orgTier: ORG_TIER_SUPER_ADMIN }],
      [{ staffId: "staff-1", roleId: "role-city", scopeKind: "org_wide", chapterId: null }],
      roles,
      chapters,
    );
    expect(deactivated.platformOwner).toBe(false);
    expect(deactivated.roleNames).toEqual([]);
  });
});
