import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadShellData } from "./shellData";
import { fetchStaffToken } from "./staffToken";

vi.mock("./staffToken", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./staffToken")>();
  return { ...actual, fetchStaffToken: vi.fn() };
});

function jwt(payload: Record<string, unknown>): string {
  const header = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = btoa(JSON.stringify(payload));
  return `${header}.${body}.sig`;
}

describe("loadShellData view-as", () => {
  beforeEach(() => {
    vi.mocked(fetchStaffToken).mockReset();
  });

  it("loads the target from the view-as token and does not mint the owner's token", async () => {
    const staffLookups: Array<Record<string, unknown>> = [];
    const supabase = {
      from(table: string) {
        const filters: Record<string, unknown> = {};
        const builder = {
          select: () => builder,
          eq: (column: string, value: unknown) => {
            filters[column] = value;
            return builder;
          },
          in: () => builder,
          single: async () => {
            staffLookups.push({ table, filters });
            return {
              data: { full_name: "Amina Malik", platform_owner: false, email: "amina@x.org", status: "active" },
              error: null,
            };
          },
          then: (resolve: (value: { data: unknown[]; error: null }) => void) => resolve({
            data: table === "organizations"
              ? [{ id: "org-1", name: "Org", logo_url: null, brand_color: null }]
              : [],
            error: null,
          }),
        };
        return builder;
      },
    };

    const exp = Math.floor(Date.now() / 1000) + 600;
    const token = jwt({
      actor_type: "impersonation",
      staff_id: "staff-2",
      platform_owner: false,
      writes_blocked: true,
      impersonating: true,
      impersonation_id: "log-1",
      impersonation_expires_at: new Date(Date.now() + 600_000).toISOString(),
      exp,
      org_roles: [{ organization_id: "org-1" }],
      module_access: [{
        organization_id: "org-1",
        module: "youth-republic",
        permissions: ["applications:read"],
      }],
    });

    const shell = await loadShellData(
      supabase as never,
      { access_token: "owner-session", user: { id: "auth-owner", email: "owner@x.org" } },
      token,
    );

    expect(fetchStaffToken).not.toHaveBeenCalled();
    expect(staffLookups[0]?.filters).toEqual({ id: "staff-2" });
    expect(shell.fullName).toBe("Amina Malik");
    expect(shell.platformOwner).toBe(false);
    expect(shell.staffToken).toBe(token);
    expect(shell.impersonation).toMatchObject({
      targetName: "Amina Malik",
      targetStaffId: "staff-2",
      impersonationId: "log-1",
    });
  });
});
