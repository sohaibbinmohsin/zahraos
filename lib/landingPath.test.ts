import { describe, expect, it } from "vitest";
import { firstAllowedDestination, youthRepublicRedirectTarget, type LandingAccess } from "./landingPath";

const none: LandingAccess = {
  canAccessDashboard: false,
  canViewDrives: false,
  canViewApplications: false,
  canViewHours: false,
  canViewVolunteers: false,
  canVerifyIdentity: false,
  canViewOrganization: false,
  canViewInquiries: false,
  canManageTeam: false,
};

describe("firstAllowedDestination", () => {
  it("lands a Youth Republic user on the dashboard", () => {
    expect(firstAllowedDestination({ ...none, canAccessDashboard: true, canViewApplications: true })).toEqual({
      href: "/youth-republic/dashboard",
      label: "Dashboard",
    });
  });

  it("uses the first Youth Republic section when the dashboard itself is closed", () => {
    expect(firstAllowedDestination({ ...none, canViewDrives: true })).toEqual({
      href: "/youth-republic/drives",
      label: "Drives",
    });
  });

  it("lands an inquiries-only user on Partner Inquiries", () => {
    expect(firstAllowedDestination({ ...none, canViewInquiries: true })).toEqual({
      href: "/team/organization/inquiries",
      label: "Partner Inquiries",
    });
  });

  it("prefers Organization before later governance pages", () => {
    expect(
      firstAllowedDestination({ ...none, canViewOrganization: true, canViewInquiries: true, canManageTeam: true }),
    ).toEqual({ href: "/team/organization", label: "Organization" });
  });

  it("lands an identity verifier with no other access on the identity queue", () => {
    expect(firstAllowedDestination({ ...none, canVerifyIdentity: true })).toEqual({
      href: "/youth-republic/identity",
      label: "Identity Verification",
    });
  });

  it("lands a physical identity verifier with no other access on Identity Verification", () => {
    expect(firstAllowedDestination({ ...none, canVerifyIdentityPhysical: true })).toEqual({
      href: "/youth-republic/identity",
      label: "Identity Verification",
    });
  });

  it("returns null when no page is allowed", () => {
    expect(firstAllowedDestination(none)).toBeNull();
  });
});

describe("youthRepublicRedirectTarget", () => {
  it("sends an inquiries-only member away from the dashboard before it paints", () => {
    expect(
      youthRepublicRedirectTarget({ ...none, canViewInquiries: true }, "/youth-republic/dashboard"),
    ).toBe("/team/organization/inquiries");
  });

  it("stays on a Youth Republic page they can open", () => {
    expect(
      youthRepublicRedirectTarget(
        { ...none, canAccessDashboard: true, canViewApplications: true },
        "/youth-republic/dashboard",
      ),
    ).toBeNull();
  });

  it("keeps an identity verifier or physical verifier on Identity Verification and sends everyone else away", () => {
    expect(
      youthRepublicRedirectTarget({ ...none, canVerifyIdentity: true }, "/youth-republic/identity"),
    ).toBeNull();
    expect(
      youthRepublicRedirectTarget({ ...none, canVerifyIdentityPhysical: true }, "/youth-republic/identity"),
    ).toBeNull();
    expect(
      youthRepublicRedirectTarget({ ...none, canViewDrives: true }, "/youth-republic/identity"),
    ).toBe("/youth-republic/drives");
  });

  it("sends a closed section to the first page they can open", () => {
    expect(
      youthRepublicRedirectTarget({ ...none, canViewDrives: true }, "/youth-republic/hours"),
    ).toBe("/youth-republic/drives");
  });
});
