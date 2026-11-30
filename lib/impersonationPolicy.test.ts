import { describe, expect, it } from "vitest";
import {
  IMPERSONATION_DEFAULT_TTL_SECONDS,
  assertMayStartImpersonation,
  bearerBlocksWrites,
  buildImpersonationLogRow,
  impersonationRequestBlocksWrite,
  impersonationTokenClaims,
  isImpersonationTokenExpired,
  normalizeImpersonationReason,
  requestClientMeta,
  resolveImpersonationTtlSeconds,
  toReadOnlyModuleAccess,
  tokenClaimsBlockWrites,
  youthRepublicCallBlocked,
} from "./impersonationPolicy";

const NOW = Date.parse("2026-11-30T12:00:00.000Z");

function jwt(payload: Record<string, unknown>): string {
  const header = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = btoa(JSON.stringify(payload));
  return `${header}.${body}.sig`;
}

const owner = { staffId: "owner-1", platformOwner: true };
const superAdmin = { staffId: "admin-1", platformOwner: false };
const target = {
  id: "staff-2",
  fullName: "Amina Malik",
  email: "amina@example.com",
  platformOwner: false,
  status: "active",
  expiresAt: null,
};

describe("view-as gate", () => {
  it("rejects a super admin and every other non-owner", () => {
    expect(() => assertMayStartImpersonation(superAdmin, target, NOW)).toThrow("forbidden");
  });

  it("rejects viewing your own account, another platform owner, and an inactive account", () => {
    expect(() => assertMayStartImpersonation(owner, { ...target, id: owner.staffId }, NOW)).toThrow("cannot_impersonate_self");
    expect(() => assertMayStartImpersonation(owner, { ...target, platformOwner: true }, NOW)).toThrow("cannot_impersonate_platform_owner");
    expect(() => assertMayStartImpersonation(owner, { ...target, status: "deactivated" }, NOW)).toThrow("target_inactive");
    expect(() => assertMayStartImpersonation(owner, { ...target, expiresAt: "2020-01-01T00:00:00.000Z" }, NOW)).toThrow("target_inactive");
  });

  it("allows a platform owner to view an active staff account", () => {
    expect(() => assertMayStartImpersonation(owner, target, NOW)).not.toThrow();
  });
});

describe("reason", () => {
  it("requires a non-blank reason", () => {
    expect(() => normalizeImpersonationReason("")).toThrow("reason_required");
    expect(() => normalizeImpersonationReason("   ")).toThrow("reason_required");
    expect(() => normalizeImpersonationReason(null)).toThrow("reason_required");
  });

  it("trims a usable reason", () => {
    expect(normalizeImpersonationReason("  support ticket 44  ")).toBe("support ticket 44");
  });
});

describe("expiry", () => {
  it("defaults to 30 minutes and rejects anything longer", () => {
    expect(resolveImpersonationTtlSeconds(undefined)).toBe(IMPERSONATION_DEFAULT_TTL_SECONDS);
    expect(resolveImpersonationTtlSeconds(15 * 60)).toBe(15 * 60);
    expect(() => resolveImpersonationTtlSeconds(IMPERSONATION_DEFAULT_TTL_SECONDS + 1)).toThrow("ttl_exceeds_hard_expiry");
    expect(() => resolveImpersonationTtlSeconds(0)).toThrow("invalid_ttl");
  });

  it("stamps the log row with a hard expires_at 30 minutes after start", () => {
    const row = buildImpersonationLogRow({
      actorStaffId: "owner-1",
      targetStaffId: "staff-2",
      reason: "check the hours queue",
      now: new Date(NOW),
      ip: "203.0.113.8",
      userAgent: "TestBrowser",
    });
    expect(row).toEqual({
      actor_staff_id: "owner-1",
      target_staff_id: "staff-2",
      reason: "check the hours queue",
      started_at: "2026-11-30T12:00:00.000Z",
      expires_at: "2026-11-30T12:30:00.000Z",
      ip: "203.0.113.8",
      user_agent: "TestBrowser",
    });
    expect(row).not.toHaveProperty("password");
  });

  it("treats a view-as token as expired at the earlier of exp and impersonation_expires_at", () => {
    const live = {
      actor_type: "impersonation",
      writes_blocked: true,
      exp: Math.floor(NOW / 1000) + 60,
      impersonation_expires_at: new Date(NOW + 30_000).toISOString(),
    };
    expect(isImpersonationTokenExpired(live, NOW)).toBe(false);
    expect(isImpersonationTokenExpired(live, NOW + 31_000)).toBe(true);
    expect(isImpersonationTokenExpired({ impersonating: true }, NOW)).toBe(true);
    expect(isImpersonationTokenExpired({ actor_type: "staff", exp: 1 }, NOW)).toBe(false);
  });
});

describe("write block", () => {
  it("blocks on the impersonation claim and not on an ordinary staff token", () => {
    expect(tokenClaimsBlockWrites({ writes_blocked: true })).toBe(true);
    expect(tokenClaimsBlockWrites({ impersonating: true })).toBe(true);
    expect(tokenClaimsBlockWrites({ actor_type: "impersonation" })).toBe(true);
    expect(tokenClaimsBlockWrites({ actor_type: "staff", platform_owner: true })).toBe(false);
    expect(tokenClaimsBlockWrites(null)).toBe(false);
  });

  it("blocks a Youth Republic write when the staff token carries the claim", () => {
    const token = jwt({
      actor_type: "impersonation",
      writes_blocked: true,
      exp: Math.floor(NOW / 1000) + 600,
    });
    expect(youthRepublicCallBlocked("verify-hours", token)).toBe(true);
    expect(youthRepublicCallBlocked("list-applications", token)).toBe(false);
    expect(youthRepublicCallBlocked("verify-hours", "staff-jwt-token")).toBe(false);
  });

  it("blocks an API write from the impersonation cookie and leaves reads and normal sessions alone", () => {
    const token = jwt({
      actor_type: "impersonation",
      writes_blocked: true,
      exp: Math.floor(NOW / 1000) + 600,
      impersonation_expires_at: new Date(NOW + 600_000).toISOString(),
    });
    expect(impersonationRequestBlocksWrite("POST", "/api/platform/update-chapter", token, NOW)).toBe(true);
    expect(impersonationRequestBlocksWrite("POST", "/api/uploads/opportunity-cover", token, NOW)).toBe(true);
    expect(impersonationRequestBlocksWrite("GET", "/api/platform/list-chapters", token, NOW)).toBe(false);
    expect(impersonationRequestBlocksWrite("POST", "/youth-republic/drives", token, NOW)).toBe(false);
    expect(impersonationRequestBlocksWrite("POST", "/api/platform/update-chapter", null, NOW)).toBe(false);
    expect(bearerBlocksWrites(token, NOW)).toBe(true);
    expect(bearerBlocksWrites("platform-session-token", NOW)).toBe(false);
  });

  it("drops write permissions from a view-as module access list", () => {
    expect(toReadOnlyModuleAccess([
      {
        organization_id: "org-1",
        module: "youth-republic",
        permissions: ["applications:read", "applications:update", "hours:read", "hours:update"],
        chapter_scopes: { "hours:update": ["c1"], "hours:read": ["c1"] },
      },
      {
        organization_id: "org-1",
        module: "youth-republic",
        permissions: ["team:write"],
      },
    ])).toEqual([
      {
        organization_id: "org-1",
        module: "youth-republic",
        permissions: ["applications:read", "hours:read"],
        chapter_scopes: { "hours:read": ["c1"] },
      },
      {
        organization_id: "org-1",
        module: "youth-republic",
        permissions: ["team:read"],
      },
    ]);
  });

  it("keeps Drives visible for a chapter lead whose only drive grant is opportunities:write", () => {
    // Live Chapter Lead rows were Operations Lead (0013/0017): opportunities:write
    // and no opportunities:read. Migration 0018 renamed the role and added
    // chapters permissions, but did not attach opportunities:read. A chapter
    // assignment scopes every key the role does hold.
    const [access] = toReadOnlyModuleAccess([
      {
        organization_id: "org-rizq",
        module: "youth-republic",
        permissions: [
          "opportunities:write",
          "noticeboard:write",
          "applications:update",
          "applications:read",
          "hours:update",
          "hours:read",
          "chapters:write",
          "chapters:read",
        ],
        chapter_scopes: {
          "opportunities:write": ["lhr"],
          "noticeboard:write": ["lhr"],
          "applications:update": ["lhr"],
          "applications:read": ["lhr"],
          "hours:update": ["lhr"],
          "hours:read": ["lhr"],
          "chapters:write": ["lhr"],
          "chapters:read": ["lhr"],
        },
      },
    ]);

    expect(access.permissions).toEqual([
      "opportunities:read",
      "noticeboard:read",
      "applications:read",
      "hours:read",
      "chapters:read",
    ]);
    expect(access.permissions).not.toContain("opportunities:write");
    expect(access.permissions).not.toContain("applications:update");
    expect(access.chapter_scopes).toEqual({
      "opportunities:read": ["lhr"],
      "noticeboard:read": ["lhr"],
      "applications:read": ["lhr"],
      "hours:read": ["lhr"],
      "chapters:read": ["lhr"],
    });
  });

  it("does not narrow an org-wide read when a write grant is chapter-scoped", () => {
    const [access] = toReadOnlyModuleAccess([
      {
        organization_id: "org-1",
        module: "youth-republic",
        permissions: ["opportunities:read", "opportunities:write"],
        chapter_scopes: { "opportunities:write": ["lhr"] },
      },
    ]);
    expect(access.permissions).toEqual(["opportunities:read"]);
    expect(access.chapter_scopes).toBeUndefined();
  });

  it("unions chapter scopes when write and update cover different chapters", () => {
    const [access] = toReadOnlyModuleAccess([
      {
        organization_id: "org-1",
        module: "youth-republic",
        permissions: ["opportunities:write", "opportunities:update"],
        chapter_scopes: {
          "opportunities:write": ["lhr"],
          "opportunities:update": ["isb"],
        },
      },
    ]);
    expect(access.permissions).toEqual(["opportunities:read"]);
    expect(access.chapter_scopes).toEqual({ "opportunities:read": ["lhr", "isb"] });
  });

  it("puts the write-block claim on the token without a password", () => {
    const claims = impersonationTokenClaims({
      actorStaffId: "owner-1",
      impersonationId: "log-1",
      expiresAt: "2026-11-30T12:30:00.000Z",
    });
    expect(claims).toMatchObject({
      impersonating: true,
      writes_blocked: true,
      impersonator_staff_id: "owner-1",
      impersonation_id: "log-1",
    });
    expect(claims).not.toHaveProperty("password");
  });
});

describe("request client meta", () => {
  it("reads the first forwarded IP and the user agent", () => {
    const headers = new Headers({
      "x-forwarded-for": "198.51.100.4, 10.0.0.1",
      "user-agent": "ZahraOS",
    });
    expect(requestClientMeta(headers)).toEqual({ ip: "198.51.100.4", userAgent: "ZahraOS" });
  });
});
