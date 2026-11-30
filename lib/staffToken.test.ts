import { describe, it, expect, vi, beforeEach } from "vitest";
import { fetchStaffToken, decodeStaffTokenClaims } from "./staffToken";

const FUNCTIONS_URL = "http://localhost:54321/functions/v1";

beforeEach(() => {
  process.env.NEXT_PUBLIC_FUNCTIONS_URL = FUNCTIONS_URL;
  vi.stubGlobal("fetch", vi.fn());
});

describe("fetchStaffToken", () => {
  it("posts to mint-staff-token with the platform access token and returns the JWT", async () => {
    (fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      new Response(JSON.stringify({ token: "signed.jwt.token" }), { status: 200 }),
    );

    const token = await fetchStaffToken("platform-session-token");

    expect(token).toBe("signed.jwt.token");
    const [url, init] = (fetch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toBe(`${FUNCTIONS_URL}/mint-staff-token`);
    expect(init.headers.Authorization).toBe("Bearer platform-session-token");
  });

  it("throws with the server's error message on failure", async () => {
    (fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 }),
    );

    await expect(fetchStaffToken("bad-token")).rejects.toThrow("unauthorized");
  });
});

describe("decodeStaffTokenClaims", () => {
  it("decodes the JWT payload without verifying the signature", () => {
    const header = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }));
    const payload = btoa(JSON.stringify({
      actor_type: "staff",
      staff_id: "staff-1",
      platform_owner: false,
      org_roles: [{ organization_id: "org-1" }],
      module_access: [{ organization_id: "org-1", module: "youth-republic", permissions: ["applications:read"] }],
    }));
    const fakeToken = `${header}.${payload}.fakesignature`;

    const claims = decodeStaffTokenClaims(fakeToken);

    expect(claims.staffId).toBe("staff-1");
    expect(claims.platformOwner).toBe(false);
    expect(claims.orgRoles).toEqual([{ organizationId: "org-1" }]);
    expect(claims.moduleAccess).toEqual([{ organizationId: "org-1", module: "youth-republic", permissions: ["applications:read"] }]);
    expect(claims.moduleAccess[0].chapterScopes).toBeUndefined();
  });

  it("decodes per-key chapter_scopes into chapterScopes", () => {
    const header = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }));
    const payload = btoa(JSON.stringify({
      actor_type: "staff",
      staff_id: "staff-1",
      platform_owner: false,
      org_roles: [{ organization_id: "org-1" }],
      module_access: [{
        organization_id: "org-1",
        module: "youth-republic",
        permissions: ["opportunities:read", "opportunities:write"],
        chapter_scopes: { "opportunities:write": ["c1", "c2"] },
      }],
    }));
    const claims = decodeStaffTokenClaims(`${header}.${payload}.fakesignature`);

    expect(claims.moduleAccess[0].chapterScopes).toEqual({ "opportunities:write": ["c1", "c2"] });
  });

  it("reads the view-as write-block claims and strips identity review", () => {
    const header = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }));
    const payload = btoa(JSON.stringify({
      actor_type: "impersonation",
      staff_id: "target-1",
      platform_owner: false,
      can_verify_identity: true,
      writes_blocked: true,
      impersonating: true,
      impersonator_staff_id: "owner-1",
      impersonation_id: "log-1",
      impersonation_expires_at: "2026-11-30T12:30:00.000Z",
      exp: 1_800_000_000,
      org_roles: [],
      module_access: [],
    }));
    const claims = decodeStaffTokenClaims(`${header}.${payload}.sig`);
    expect(claims.impersonating).toBe(true);
    expect(claims.writesBlocked).toBe(true);
    expect(claims.impersonatorStaffId).toBe("owner-1");
    expect(claims.impersonationId).toBe("log-1");
    expect(claims.staffId).toBe("target-1");
    expect(claims.platformOwner).toBe(false);
    expect(claims.canVerifyIdentity).toBe(false);
  });

  it("exposes can_verify_identity and treats a missing claim as false", () => {
    const header = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }));
    const withClaim = btoa(JSON.stringify({
      actor_type: "staff",
      staff_id: "staff-1",
      platform_owner: true,
      can_verify_identity: true,
      org_roles: [],
      module_access: [],
    }));
    expect(decodeStaffTokenClaims(`${header}.${withClaim}.sig`).canVerifyIdentity).toBe(true);

    const withoutClaim = btoa(JSON.stringify({
      actor_type: "staff",
      staff_id: "staff-1",
      platform_owner: true,
      org_roles: [],
      module_access: [],
    }));
    expect(decodeStaffTokenClaims(`${header}.${withoutClaim}.sig`).canVerifyIdentity).toBe(false);

    const explicitFalse = btoa(JSON.stringify({
      actor_type: "staff",
      staff_id: "staff-1",
      platform_owner: false,
      can_verify_identity: false,
      org_roles: [],
      module_access: [],
    }));
    expect(decodeStaffTokenClaims(`${header}.${explicitFalse}.sig`).canVerifyIdentity).toBe(false);
  });
});
