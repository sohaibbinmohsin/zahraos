import { readFileSync } from "node:fs";
import path from "node:path";
import { render, screen, waitFor, within, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { AppShell } from "./AppShell";
import { getBrowserSupabaseClient } from "@/lib/supabase/browserClient";
import { fetchStaffToken } from "@/lib/staffToken";

const { routerPush, routerRefresh, pathnameRef } = vi.hoisted(() => ({
  routerPush: vi.fn(),
  routerRefresh: vi.fn(),
  pathnameRef: { current: "" },
}));

vi.mock("@/lib/supabase/browserClient");
vi.mock("@/lib/staffToken", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/staffToken")>();
  return { ...actual, fetchStaffToken: vi.fn() };
});
vi.mock("@/lib/youthRepublicFunctions", () => ({
  listApplications: vi.fn().mockResolvedValue({
    applications: [
      { id: "app-1", status: "submitted" },
      { id: "app-2", status: "under_review" },
      { id: "app-3", status: "approved" },
    ],
  }),
  listActivityHours: vi.fn().mockResolvedValue({
    activity: [
      { id: "h-1", verificationStatus: "pending" },
      { id: "h-2", verificationStatus: "approved" },
    ],
  }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: routerPush, refresh: routerRefresh }),
  usePathname: () => pathnameRef.current,
}));

function encodeFakeToken(payload: Record<string, unknown>) {
  const header = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = btoa(JSON.stringify(payload));
  return `${header}.${body}.sig`;
}

function mockSupabase(options: {
  initialSession?: { access_token: string; user?: { id?: string; email?: string } } | null;
  staffRow: { full_name: string; platform_owner: boolean; email?: string; status?: string };
  orgTierRows: Array<{ organization_id: string; org_tier: string }>;
  organizations: Array<{ id: string; name: string; logo_url?: string | null; brand_color?: string | null }>;
  staffRoleAssignments?: Array<{ staff_id: string }>;
  activeStaffRows?: Array<{ id: string }>;
}) {
  const authStateListeners: Array<(event: string, session: { access_token: string } | null) => void> = [];

  return {
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: options.initialSession === undefined ? { access_token: "platform-token" } : options.initialSession },
      }),
      onAuthStateChange: vi.fn((callback: (event: string, session: { access_token: string } | null) => void) => {
        authStateListeners.push(callback);
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      }),
      signOut: vi.fn().mockResolvedValue({ error: null }),
    },
    from(table: string) {
      if (table === "staff") {
        return {
          select: () => ({
            eq: () => ({
              single: () => Promise.resolve({ data: options.staffRow, error: null }),
            }),
            in: () => ({
              eq: () => Promise.resolve({ data: options.activeStaffRows ?? [{ id: "s1" }, { id: "s2" }, { id: "s3" }, { id: "s4" }], error: null }),
            }),
          }),
        };
      }
      if (table === "staff_org_roles") {
        return {
          select: () => ({
            eq: () => Promise.resolve({ data: options.orgTierRows, error: null }),
          }),
        };
      }
      if (table === "organizations") {
        return {
          select: () => ({
            in: () => Promise.resolve({ data: options.organizations, error: null }),
            then: (resolve: (value: { data: typeof options.organizations; error: null }) => void) =>
              resolve({ data: options.organizations, error: null }),
          }),
        };
      }
      if (table === "staff_role_assignments") {
        return {
          select: () => ({
            eq: () => Promise.resolve({
              data: options.staffRoleAssignments ?? [{ staff_id: "s1" }, { staff_id: "s2" }, { staff_id: "s3" }, { staff_id: "s4" }],
              error: null,
            }),
          }),
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
    __emitAuthStateChange(event: string, session: { access_token: string } | null) {
      for (const listener of authStateListeners) listener(event, session);
    },
  };
}

describe("AppShell", () => {
  // Sign-out leaves via window.location, which jsdom does not implement.
  const assignSpy = vi.fn();

  beforeEach(() => {
    vi.mocked(fetchStaffToken).mockReset();
    routerPush.mockReset();
    routerRefresh.mockReset();
    assignSpy.mockReset();
    pathnameRef.current = "";
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...window.location, pathname: "/youth-republic/dashboard", assign: assignSpy },
    });
  });

  it("renders children, the staff's name, and an Organizations link for a platform_owner", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        staffRow: { full_name: "Owner Person", platform_owner: true },
        orgTierRows: [],
        organizations: [],
      }) as never,
    );
    vi.mocked(fetchStaffToken).mockResolvedValue(
      encodeFakeToken({ actor_type: "staff", staff_id: "s1", platform_owner: true, org_roles: [], module_access: [] }),
    );

    render(
      <AppShell>
        <p>page content</p>
      </AppShell>,
    );

    // The shell holds page content back behind a skeleton until the account
    // (and its selected org) resolves, so no screen flashes a "select an
    // organization" empty state during hydration.
    await waitFor(() => expect(screen.getByText("OP")).toBeInTheDocument());
    expect(screen.getByText("page content")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Organizations" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Identity Verification" })).not.toBeInTheDocument();
  });

  it("shows Team & Access links for a platform_owner even with no staff_org_roles row, and lets them pick any organization", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        staffRow: { full_name: "Owner Person", platform_owner: true },
        // A platform_owner deliberately has NO staff_org_roles row — their
        // authority is the global flag, not a per-org tier assignment.
        orgTierRows: [],
        // Two orgs: the switcher intentionally hides itself for a single
        // option (OrgSwitcher.tsx), so this also proves the switcher
        // actually renders with every org, not just that Staff/Roles show.
        organizations: [
          { id: "org-1", name: "Rizq Test Org" },
          { id: "org-2", name: "Some Other Org" },
        ],
      }) as never,
    );
    vi.mocked(fetchStaffToken).mockResolvedValue(
      // org_roles/module_access are empty too — mintStaffToken never
      // populates them from a bare platform_owner flag alone.
      encodeFakeToken({ actor_type: "staff", staff_id: "s1", platform_owner: true, org_roles: [], module_access: [] }),
    );

    render(
      <AppShell>
        <p>page content</p>
      </AppShell>,
    );

    await waitFor(() => expect(screen.getByRole("link", { name: "Team Members" })).toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Roles & Permissions" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Audit Log" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Organization" })).toBeInTheDocument();
    const switcher = screen.getByRole("combobox", { name: "Organization" });
    expect(within(switcher).getByRole("option", { name: "Rizq Test Org" })).toBeInTheDocument();
    expect(within(switcher).getByRole("option", { name: "Some Other Org" })).toBeInTheDocument();
    expect(switcher).toHaveValue("org-1");
  });

  it("shows Team & Access links only when the staff is admin/super_admin for the selected org", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        staffRow: { full_name: "Org Admin", platform_owner: false },
        orgTierRows: [{ organization_id: "org-1", org_tier: "admin" }],
        organizations: [{ id: "org-1", name: "Rizq" }],
      }) as never,
    );
    vi.mocked(fetchStaffToken).mockResolvedValue(
      encodeFakeToken({
        actor_type: "staff",
        staff_id: "s2",
        platform_owner: false,
        org_roles: [{ organization_id: "org-1" }],
        module_access: [],
      }),
    );

    render(
      <AppShell>
        <p>page content</p>
      </AppShell>,
    );

    await waitFor(() => expect(screen.getByRole("link", { name: "Team Members" })).toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Roles & Permissions" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Audit Log" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Organization" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Organizations" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Identity Verification" })).not.toBeInTheDocument();
  });

  it("shows neither Team & Access nor Organizations for a regular staff member with no org_tier", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        staffRow: { full_name: "Regular Staff", platform_owner: false },
        orgTierRows: [],
        organizations: [{ id: "org-1", name: "Rizq" }],
      }) as never,
    );
    vi.mocked(fetchStaffToken).mockResolvedValue(
      encodeFakeToken({
        actor_type: "staff",
        staff_id: "s3",
        platform_owner: false,
        org_roles: [],
        module_access: [{ organization_id: "org-1", module: "youth-republic", permissions: ["applications:read"] }],
      }),
    );

    render(
      <AppShell>
        <p>page content</p>
      </AppShell>,
    );

    await waitFor(() => expect(screen.getByText("RS")).toBeInTheDocument());
    expect(screen.queryByText("Team & Governance")).not.toBeInTheDocument();
    expect(screen.queryByRole("separator")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Hours" })).not.toBeInTheDocument();
    expect(screen.queryByText("Hours Verification")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Applications" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Identity Verification" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Team Members" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Roles & Permissions" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Audit Log" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Organization" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Organizations" })).not.toBeInTheDocument();
  });

  it("loads claims once a login completes after mount, without requiring a reload", async () => {
    const supabaseClient = mockSupabase({
      initialSession: null,
      staffRow: { full_name: "Late Login Person", platform_owner: false },
      orgTierRows: [{ organization_id: "org-1", org_tier: "admin" }],
      organizations: [{ id: "org-1", name: "Rizq" }],
    });
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(supabaseClient as never);
    vi.mocked(fetchStaffToken).mockResolvedValue(
      encodeFakeToken({
        actor_type: "staff",
        staff_id: "s4",
        platform_owner: false,
        org_roles: [{ organization_id: "org-1" }],
        module_access: [],
      }),
    );

    render(
      <AppShell>
        <p>page content</p>
      </AppShell>,
    );

    // Mounted before the session was hydrated: no staff name or nav yet.
    expect(screen.queryByText("Late Login Person")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Team Members" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Organization" })).not.toBeInTheDocument();

    // Simulate the login completing after mount via Supabase's auth state change event.
    await act(async () => {
      supabaseClient.__emitAuthStateChange("SIGNED_IN", { access_token: "fresh-token" });
    });

    await waitFor(() => expect(screen.getByText("LP")).toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Team Members" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Roles & Permissions" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Audit Log" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Organization" })).toBeInTheDocument();
  });

  it("signs the staff out and leaves for /login via a document navigation", async () => {
    const supabaseClient = mockSupabase({
      staffRow: { full_name: "Owner Person", platform_owner: true },
      orgTierRows: [],
      organizations: [],
    });
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(supabaseClient as never);
    vi.mocked(fetchStaffToken).mockResolvedValue(
      encodeFakeToken({ actor_type: "staff", staff_id: "s1", platform_owner: true, org_roles: [], module_access: [] }),
    );

    const user = userEvent.setup();
    render(
      <AppShell>
        <p>page content</p>
      </AppShell>,
    );

    await waitFor(() => expect(screen.getByText("OP")).toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Organizations" })).toBeInTheDocument();

    // The separate header button is removed; signing out happens via the user profile dropdown
    expect(screen.queryByRole("button", { name: "Sign out" })).not.toBeInTheDocument();
    // Sign-out now asks for confirmation; without a ConfirmProvider the hook
    // falls back to window.confirm.
    window.confirm = vi.fn().mockReturnValue(true);
    await user.click(screen.getByLabelText("User Profile Menu"));
    await user.click(screen.getByRole("button", { name: "Sign Out" }));

    await waitFor(() => expect(supabaseClient.auth.signOut).toHaveBeenCalled());
    // The shell deliberately does NOT clear its state in place — doing so
    // repainted the current page with no org for a beat. It leaves via the
    // browser instead, which tears the whole document (and caches) down.
    await waitFor(() => expect(assignSpy).toHaveBeenCalledWith("/login"));
    expect(routerPush).not.toHaveBeenCalledWith("/login");
  });

  it("displays the user's email instead of staff ID in the profile dropdown menu", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        staffRow: { full_name: "Sohaib Mohsin", platform_owner: true, email: "sohaib@youthrepublic.org" },
        orgTierRows: [],
        organizations: [],
      }) as never,
    );
    vi.mocked(fetchStaffToken).mockResolvedValue(
      encodeFakeToken({ actor_type: "staff", staff_id: "s1-abc-123456", platform_owner: true, org_roles: [], module_access: [] }),
    );

    const user = userEvent.setup();
    render(
      <AppShell>
        <p>page content</p>
      </AppShell>,
    );

    await waitFor(() => expect(screen.getByText("SM")).toBeInTheDocument());
    await user.click(screen.getByLabelText("User Profile Menu"));
    expect(screen.getByText("Sohaib Mohsin")).toBeInTheDocument();

    expect(screen.getByText("sohaib@youthrepublic.org")).toBeInTheDocument();
    expect(screen.queryByText(/ID: s1-abc/i)).not.toBeInTheDocument();
  });

  it("uses first letter of first and last word for 3+ word names in the header circle", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        staffRow: { full_name: "Sohaib Bin Mohsin", platform_owner: true },
        orgTierRows: [],
        organizations: [],
      }) as never,
    );
    vi.mocked(fetchStaffToken).mockResolvedValue(
      encodeFakeToken({ actor_type: "staff", staff_id: "s1", platform_owner: true, org_roles: [], module_access: [] }),
    );

    render(
      <AppShell>
        <p>page content</p>
      </AppShell>,
    );

    await waitFor(() => expect(screen.getByText("SM")).toBeInTheDocument());
  });

  it("displays highest access role in the user pill and all roles in the dropdown card in Title Case", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        staffRow: { full_name: "Rizq Admin", platform_owner: false, email: "admin@rizq.example.com" },
        orgTierRows: [{ organization_id: "org-1", org_tier: "super_admin" }],
        organizations: [{ id: "org-1", name: "Rizq" }],
      }) as never,
    );
    vi.mocked(fetchStaffToken).mockResolvedValue(
      encodeFakeToken({ actor_type: "staff", staff_id: "s1", platform_owner: false, org_roles: [{ organization_id: "org-1" }], module_access: [] }),
    );

    const user = userEvent.setup();
    render(
      <AppShell>
        <p>page content</p>
      </AppShell>,
    );

    await waitFor(() => expect(screen.getByText("RA")).toBeInTheDocument());

    // The header is the initials circle only. The name and role stay on the card.
    expect(screen.queryByText("Rizq Admin")).not.toBeInTheDocument();
    expect(screen.queryByText("Super Admin")).not.toBeInTheDocument();

    await user.click(screen.getByLabelText("User Profile Menu"));
    expect(screen.getByText("Rizq Admin")).toBeInTheDocument();
    expect(screen.getByText("admin@rizq.example.com")).toBeInTheDocument();
    expect(screen.getByText("Super Admin")).toBeInTheDocument();
  });

  it("renders the selected org's name and logo in the sidebar, and ZahraOS 2026 with Mohsin bird logo in footer", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        staffRow: { full_name: "Admin Staff", platform_owner: true },
        orgTierRows: [],
        organizations: [{ id: "org-1", name: "Rizq Foundation", logo_url: "https://cdn.example.com/rizq.png", brand_color: "#C0392B" }],
      }) as never,
    );
    vi.mocked(fetchStaffToken).mockResolvedValue(
      encodeFakeToken({ actor_type: "staff", staff_id: "s1", platform_owner: true, org_roles: [], module_access: [] }),
    );

    render(
      <AppShell>
        <p>page content</p>
      </AppShell>,
    );

    await waitFor(() => expect(screen.getByText("AS")).toBeInTheDocument());

    // Sidebar brand header: the selected org's name + its uploaded logo
    await waitFor(() => expect(screen.getByText("Rizq Foundation")).toBeInTheDocument());
    const orgLogoImg = screen.getByRole("img", { name: "Rizq Foundation logo" });
    expect(orgLogoImg).toHaveAttribute("src", "https://cdn.example.com/rizq.png");

    // Sidebar footer: ZahraOS © 2026 and Mohsin Project white bird
    expect(screen.getByText(/ZahraOS © 2026/i)).toBeInTheDocument();
    const credit = screen.getByRole("link", { name: "A free software by The Mohsin Project" });
    expect(credit).toHaveAttribute("href", "https://themohsinproject.org");
    expect(credit).toHaveAttribute("target", "_blank");
    expect(credit).toHaveAttribute("rel", "noopener noreferrer");
    expect(credit).toHaveClass("sidebar-project-link");
    expect(credit.querySelector("img")).toBeNull();
    const birdImg = screen.getByRole("img", { name: "The Mohsin Project" });
    expect(birdImg).toHaveAttribute("src", "/assets/mohsin-project-white-bird.png");
    expect(credit.parentElement).toContainElement(birdImg);

    const css = readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8");
    const creditRule = css.match(/\.sidebar-project-link[\s\S]*?\{[^}]+\}/)?.[0] ?? "";
    expect(creditRule).toContain(":hover");
    expect(creditRule).toContain(":visited");
    expect(creditRule).toContain("color: inherit");
    expect(creditRule).toContain("text-decoration: none");

    // Sidebar badges: Opportunities and Volunteers have no badges
    expect(document.getElementById("side-badge-opps")).toBeNull();
    expect(document.getElementById("side-badge-vols")).toBeNull();

    // Applications, Hours, and Team Members have dynamic counts
    await waitFor(() => {
      expect(document.getElementById("side-badge-apps")).toHaveTextContent("2");
      expect(document.getElementById("side-badge-hours")).toHaveTextContent("1");
      expect(document.getElementById("side-badge-team")).toHaveTextContent("4");
    });
  });

  it("falls back to org initials in the sidebar when the org has no logo", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        staffRow: { full_name: "Admin Staff", platform_owner: true },
        orgTierRows: [],
        organizations: [{ id: "org-1", name: "Green Earth Trust", logo_url: null, brand_color: "#1F7A1F" }],
      }) as never,
    );
    vi.mocked(fetchStaffToken).mockResolvedValue(
      encodeFakeToken({ actor_type: "staff", staff_id: "s1", platform_owner: true, org_roles: [], module_access: [] }),
    );

    render(
      <AppShell>
        <p>page content</p>
      </AppShell>,
    );

    await waitFor(() => expect(screen.getByText("Green Earth Trust")).toBeInTheDocument());
    expect(screen.queryByRole("img", { name: /Green Earth Trust logo/i })).not.toBeInTheDocument();
    // Two-letter initials chip
    expect(screen.getByText("GE")).toBeInTheDocument();
  });

  it("toggles sidebar collapsed state via toggle button, logo button, and empty sidebar click", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        staffRow: { full_name: "Admin Staff", platform_owner: true },
        orgTierRows: [],
        organizations: [],
      }) as never,
    );
    vi.mocked(fetchStaffToken).mockResolvedValue(
      encodeFakeToken({ actor_type: "staff", staff_id: "s1", platform_owner: true, org_roles: [], module_access: [] }),
    );

    const user = userEvent.setup();
    const { container } = render(
      <AppShell>
        <p>page content</p>
      </AppShell>,
    );

    await waitFor(() => expect(screen.getByText("AS")).toBeInTheDocument());

    const aside = container.querySelector("aside.app-sidebar");
    expect(aside).not.toBeNull();
    expect(aside).not.toHaveClass("collapsed");

    // 1. Collapse via sidebar-toggle-btn
    const toggleBtn = screen.getByRole("button", { name: "Toggle Sidebar" });
    await user.click(toggleBtn);
    expect(aside).toHaveClass("collapsed");

    // 2. Expand via collapsed logo button
    const logoBtn = screen.getByRole("button", { name: "Expand Sidebar" });
    await user.click(logoBtn);
    expect(aside).not.toHaveClass("collapsed");

    // Re-collapse
    await user.click(screen.getByRole("button", { name: "Toggle Sidebar" }));
    expect(aside).toHaveClass("collapsed");

    // 3. Expand via clicking empty space on the collapsed aside
    await user.click(aside!);
    expect(aside).not.toHaveClass("collapsed");
  });

  it("shows a loading indicator until claims load, then hides it on the success path", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        staffRow: { full_name: "Owner Person", platform_owner: true },
        orgTierRows: [],
        organizations: [],
      }) as never,
    );
    vi.mocked(fetchStaffToken).mockResolvedValue(
      encodeFakeToken({ actor_type: "staff", staff_id: "s1", platform_owner: true, org_roles: [], module_access: [] }),
    );

    render(
      <AppShell>
        <p>page content</p>
      </AppShell>,
    );

    expect(screen.getByText(/loading/i)).toBeInTheDocument();
    // Prior to claims resolving, non-authorized headers must not render (zero orphaned headers)
    expect(screen.queryByText("Team & Governance")).not.toBeInTheDocument();

    await waitFor(() => expect(screen.getByText("OP")).toBeInTheDocument());
    expect(screen.queryByText(/loading/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    expect(screen.getByText("Team & Governance")).toBeInTheDocument();
  });

  it("shows a visible error state (not a blank no-access shell) when loading claims fails, and can retry", async () => {
    const supabaseClient = mockSupabase({
      staffRow: { full_name: "Recovered Person", platform_owner: true },
      orgTierRows: [],
      organizations: [],
    });
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(supabaseClient as never);
    vi.mocked(fetchStaffToken)
      .mockRejectedValueOnce(new Error("network_error"))
      .mockResolvedValueOnce(
        encodeFakeToken({ actor_type: "staff", staff_id: "s5", platform_owner: true, org_roles: [], module_access: [] }),
      );

    const user = userEvent.setup();
    render(
      <AppShell>
        <p>page content</p>
      </AppShell>,
    );

    await waitFor(() => expect(screen.getByText(/could not load your account/i)).toBeInTheDocument());
    expect(screen.queryByText("Recovered Person")).not.toBeInTheDocument();
    // Page content still renders underneath the error banner — the shell doesn't blank the page.
    expect(screen.getByText("page content")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => expect(screen.getByText("RP")).toBeInTheDocument());
    expect(screen.queryByText(/could not load your account/i)).not.toBeInTheDocument();
  });

  it("refreshes staff claims periodically so a long-lived session's token doesn't go stale", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      vi.mocked(getBrowserSupabaseClient).mockReturnValue(
        mockSupabase({
          staffRow: { full_name: "Owner Person", platform_owner: false },
          orgTierRows: [],
          organizations: [],
        }) as never,
      );
      vi.mocked(fetchStaffToken)
        .mockResolvedValueOnce(
          encodeFakeToken({ actor_type: "staff", staff_id: "s1", platform_owner: false, org_roles: [], module_access: [] }),
        )
        .mockResolvedValueOnce(
          encodeFakeToken({ actor_type: "staff", staff_id: "s1", platform_owner: true, org_roles: [], module_access: [] }),
        );

      render(
        <AppShell>
          <p>page content</p>
        </AppShell>,
      );

      await waitFor(() => expect(screen.getByText("OP")).toBeInTheDocument());
      expect(fetchStaffToken).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("link", { name: "Organizations" })).not.toBeInTheDocument();

      // Advance past the refresh interval — a second fetchStaffToken call should
      // land updated claims (platform_owner flips true) without any user action.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(45 * 60 * 1000);
      });

      await waitFor(() => expect(fetchStaffToken).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(screen.getByRole("link", { name: "Organizations" })).toBeInTheDocument());
      expect(vi.mocked(getBrowserSupabaseClient)().auth.signOut).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("hides Team & Governance label and divider for non-admin staff", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        staffRow: { full_name: "Youth Officer", platform_owner: false },
        orgTierRows: [],
        organizations: [{ id: "org-1", name: "Rizq" }],
      }) as never,
    );
    vi.mocked(fetchStaffToken).mockResolvedValue(
      encodeFakeToken({
        actor_type: "staff",
        staff_id: "s10",
        platform_owner: false,
        org_roles: [],
        module_access: [
          {
            organization_id: "org-1",
            module: "youth-republic",
            permissions: ["opportunities:read", "applications:read"],
          },
        ],
      }),
    );

    render(
      <AppShell>
        <p>youth content</p>
      </AppShell>,
    );

    await waitFor(() => expect(screen.getByText("YO")).toBeInTheDocument());

    // Team & Governance label and its preceding separator must not exist in DOM
    expect(screen.queryByText("Team & Governance")).not.toBeInTheDocument();
    expect(screen.queryByRole("separator")).not.toBeInTheDocument();
  });

  it("hides Hours Verification nav link for staff without hours permissions", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        staffRow: { full_name: "Application Reviewer", platform_owner: false },
        orgTierRows: [],
        organizations: [{ id: "org-1", name: "Rizq" }],
      }) as never,
    );
    vi.mocked(fetchStaffToken).mockResolvedValue(
      encodeFakeToken({
        actor_type: "staff",
        staff_id: "s11",
        platform_owner: false,
        org_roles: [],
        module_access: [
          {
            organization_id: "org-1",
            module: "youth-republic",
            permissions: ["applications:read", "applications:update"],
          },
        ],
      }),
    );

    render(
      <AppShell>
        <p>reviewer content</p>
      </AppShell>,
    );

    await waitFor(() => expect(screen.getByText("AR")).toBeInTheDocument());

    // Hours verification link must not be present
    expect(screen.queryByText("Hours Verification")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Hours" })).not.toBeInTheDocument();

    // Applications should be present
    expect(screen.getByRole("link", { name: "Applications" })).toBeInTheDocument();
  });

  it("shows Hours Verification nav link for staff with hours:read permission", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        staffRow: { full_name: "Hours Auditor", platform_owner: false },
        orgTierRows: [],
        organizations: [{ id: "org-1", name: "Rizq" }],
      }) as never,
    );
    vi.mocked(fetchStaffToken).mockResolvedValue(
      encodeFakeToken({
        actor_type: "staff",
        staff_id: "s12",
        platform_owner: false,
        org_roles: [],
        module_access: [
          {
            organization_id: "org-1",
            module: "youth-republic",
            permissions: ["hours:read"],
          },
        ],
      }),
    );

    render(
      <AppShell>
        <p>auditor content</p>
      </AppShell>,
    );

    await waitFor(() => expect(screen.getByText("HA")).toBeInTheDocument());

    expect(screen.getByText("Hours Verification")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Hours" })).toBeInTheDocument();
    expect(document.querySelector(".sidebar-module-divider")).not.toBeInTheDocument();
    expect(document.querySelector(".sidebar-nav .nav-group-label")).not.toHaveClass("nav-group-follow");
  });

  it("keeps the divider when a custom role has both a Youth Republic group and governance", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        staffRow: { full_name: "Hours And Inquiries", platform_owner: false },
        orgTierRows: [],
        organizations: [{ id: "org-1", name: "Rizq" }],
      }) as never,
    );
    vi.mocked(fetchStaffToken).mockResolvedValue(
      encodeFakeToken({
        actor_type: "staff",
        staff_id: "s15",
        platform_owner: false,
        org_roles: [{ organization_id: "org-1" }],
        module_access: [
          {
            organization_id: "org-1",
            module: "youth-republic",
            permissions: ["hours:read", "inquiries:read"],
          },
        ],
      }),
    );

    render(
      <AppShell>
        <p>mixed content</p>
      </AppShell>,
    );

    await waitFor(() => expect(screen.getByText("HI")).toBeInTheDocument());
    const groups = [...document.querySelectorAll(".sidebar-nav .nav-group-label")];
    expect(groups.map((el) => el.textContent)).toEqual(["Youth Republic", "Team & Governance"]);
    expect(groups[0]).not.toHaveClass("nav-group-follow");
    expect(groups[1]).toHaveClass("nav-group-follow");
    expect(document.querySelector(".sidebar-module-divider")).toBeInTheDocument();
  });

  it("shows Partner Inquiries link when canViewInquiries is true, and hides when false", async () => {
    // 1. Custom role with only inquiries:read -> Partner Inquiries in sidebar (no team:write needed)
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        staffRow: { full_name: "Inquiries Reader", platform_owner: false },
        orgTierRows: [],
        organizations: [{ id: "org-1", name: "Rizq" }],
      }) as never,
    );
    vi.mocked(fetchStaffToken).mockResolvedValue(
      encodeFakeToken({
        actor_type: "staff",
        staff_id: "s13",
        platform_owner: false,
        org_roles: [{ organization_id: "org-1" }],
        module_access: [
          {
            organization_id: "org-1",
            module: "youth-republic",
            permissions: ["inquiries:read"],
          },
        ],
      }),
    );

    const { unmount } = render(
      <AppShell>
        <p>reader content</p>
      </AppShell>,
    );

    await waitFor(() => expect(screen.getByText("IR")).toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Partner Inquiries" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Team Members" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Organization" })).not.toBeInTheDocument();
    // The first group sits under the logo. No leading divider or follow margin.
    expect(document.querySelector(".sidebar-module-divider")).not.toBeInTheDocument();
    expect(screen.getByText("Team & Governance")).not.toHaveClass("nav-group-follow");

    unmount();

    // 2. Chapter-scoped staff with team:write -> isChapterScoped = true, so canViewInquiries = false
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        staffRow: { full_name: "Chapter Lead", platform_owner: false },
        orgTierRows: [],
        organizations: [{ id: "org-1", name: "Rizq" }],
      }) as never,
    );
    vi.mocked(fetchStaffToken).mockResolvedValue(
      encodeFakeToken({
        actor_type: "staff",
        staff_id: "s14",
        platform_owner: false,
        org_roles: [],
        module_access: [
          {
            organization_id: "org-1",
            module: "youth-republic",
            permissions: ["team:write"],
            chapter_scopes: {
              "team:write": ["c-1"],
            },
          },
        ],
      }),
    );

    render(
      <AppShell>
        <p>chapter lead content</p>
      </AppShell>,
    );

    await waitFor(() => expect(screen.getByText("CL")).toBeInTheDocument());
    // Organization link is shown because canManageTeam is true
    expect(screen.getByRole("link", { name: "Organization" })).toBeInTheDocument();
    // Partner Inquiries must be hidden
    expect(screen.queryByRole("link", { name: "Partner Inquiries" })).not.toBeInTheDocument();
  });

  it("immediately signs out and redirects to /login when staff account is deactivated", async () => {
    const supabaseClient = mockSupabase({
      staffRow: { full_name: "Deactivated Lead", platform_owner: false, status: "deactivated" },
      orgTierRows: [],
      organizations: [],
    });
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(supabaseClient as never);
    vi.mocked(fetchStaffToken).mockRejectedValue(new Error("unauthorized"));

    render(
      <AppShell>
        <p>secret content</p>
      </AppShell>,
    );

    await waitFor(() => expect(supabaseClient.auth.signOut).toHaveBeenCalled());
    await waitFor(() => expect(assignSpy).toHaveBeenCalledWith("/login"));
  });

  it("shows Identity verification only when the staff token has can_verify_identity", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        staffRow: { full_name: "Identity Reviewer", platform_owner: false },
        orgTierRows: [],
        organizations: [{ id: "org-1", name: "Rizq" }],
      }) as never,
    );
    vi.mocked(fetchStaffToken).mockResolvedValue(
      encodeFakeToken({
        actor_type: "staff",
        staff_id: "s-identity",
        platform_owner: false,
        can_verify_identity: true,
        org_roles: [{ organization_id: "org-1" }],
        module_access: [],
      }),
    );

    render(
      <AppShell>
        <p>identity queue</p>
      </AppShell>,
    );

    await waitFor(() =>
      expect(screen.getByRole("link", { name: "Identity Verification" })).toBeInTheDocument(),
    );
    expect(screen.getByRole("link", { name: "Identity Verification" })).toHaveAttribute(
      "href",
      "/youth-republic/identity",
    );
    expect(screen.queryByRole("link", { name: "Dashboard" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Volunteers" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Applications" })).not.toBeInTheDocument();
  });

  it("hides Identity verification while a view-as token still carries the claim", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        staffRow: { full_name: "Viewed Reviewer", platform_owner: false },
        orgTierRows: [],
        organizations: [{ id: "org-1", name: "Rizq" }],
      }) as never,
    );
    vi.mocked(fetchStaffToken).mockResolvedValue(
      encodeFakeToken({
        actor_type: "impersonation",
        staff_id: "s-target",
        platform_owner: false,
        can_verify_identity: true,
        impersonating: true,
        writes_blocked: true,
        org_roles: [{ organization_id: "org-1" }],
        module_access: [],
      }),
    );

    render(
      <AppShell>
        <p>view as</p>
      </AppShell>,
    );

    await waitFor(() => expect(screen.getByText("view as")).toBeInTheDocument());
    expect(screen.queryByRole("link", { name: "Identity Verification" })).not.toBeInTheDocument();
  });

  it("shows Identity Verification for leads with youth-republic identity:verify_physical permission", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase({
        staffRow: { full_name: "Chapter Lead", platform_owner: false },
        orgTierRows: [],
        organizations: [{ id: "org-1", name: "Rizq" }],
      }) as never,
    );
    vi.mocked(fetchStaffToken).mockResolvedValue(
      encodeFakeToken({
        actor_type: "staff",
        staff_id: "s-lead",
        platform_owner: false,
        can_verify_identity: false,
        org_roles: [{ organization_id: "org-1" }],
        module_access: [
          {
            organization_id: "org-1",
            module: "youth-republic",
            permissions: ["opportunities:read", "identity:verify_physical"],
          },
        ],
      }),
    );

    render(
      <AppShell>
        <p>lead portal</p>
      </AppShell>,
    );

    await waitFor(() =>
      expect(screen.getByRole("link", { name: "Identity Verification" })).toBeInTheDocument(),
    );
    expect(screen.getByRole("link", { name: "Identity Verification" })).toHaveAttribute(
      "href",
      "/youth-republic/identity",
    );
  });

  it("remints staff claims from the refreshed session when the window regains focus", async () => {
    const supabaseClient = mockSupabase({
      staffRow: { full_name: "Active Person", platform_owner: true },
      orgTierRows: [],
      organizations: [],
    });
    let phase: "boot" | "focus" = "boot";
    supabaseClient.auth.getSession.mockImplementation(async () => ({
      data: { session: { access_token: phase === "focus" ? "refreshed-token" : "platform-token" } },
    }));
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(supabaseClient as never);
    vi.mocked(fetchStaffToken).mockImplementation(async (token: string) => {
      if (phase === "focus" && token !== "refreshed-token") throw new Error("unauthorized");
      return encodeFakeToken({
        actor_type: "staff",
        staff_id: "s1",
        platform_owner: true,
        org_roles: [],
        module_access: [],
      });
    });

    render(
      <AppShell>
        <p>still working</p>
      </AppShell>,
    );

    await waitFor(() => expect(screen.getByText("AP")).toBeInTheDocument());
    phase = "focus";
    window.dispatchEvent(new Event("focus"));

    await waitFor(() => expect(fetchStaffToken).toHaveBeenCalledWith("refreshed-token"));
    expect(supabaseClient.auth.signOut).not.toHaveBeenCalled();
    expect(assignSpy).not.toHaveBeenCalled();
  });

  it("signs out on focus when the refreshed session is still rejected", async () => {
    const supabaseClient = mockSupabase({
      staffRow: { full_name: "Revoked Person", platform_owner: false },
      orgTierRows: [],
      organizations: [],
    });
    let phase: "boot" | "focus" = "boot";
    supabaseClient.auth.getSession.mockImplementation(async () => ({
      data: { session: { access_token: phase === "focus" ? "refreshed-token" : "platform-token" } },
    }));
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(supabaseClient as never);
    vi.mocked(fetchStaffToken).mockImplementation(async () => {
      if (phase === "focus") throw new Error("unauthorized");
      return encodeFakeToken({
        actor_type: "staff",
        staff_id: "s1",
        platform_owner: false,
        org_roles: [],
        module_access: [],
      });
    });

    render(
      <AppShell>
        <p>revoked</p>
      </AppShell>,
    );

    await waitFor(() => expect(screen.getByText("RP")).toBeInTheDocument());
    phase = "focus";
    window.dispatchEvent(new Event("focus"));

    await waitFor(() => expect(supabaseClient.auth.signOut).toHaveBeenCalled());
    await waitFor(() => expect(assignSpy).toHaveBeenCalledWith("/login"));
  });

  it("stays signed in on focus when the session cannot be refreshed yet", async () => {
    const supabaseClient = mockSupabase({
      staffRow: { full_name: "Active Person", platform_owner: true },
      orgTierRows: [],
      organizations: [],
    });
    let phase: "boot" | "focus" = "boot";
    supabaseClient.auth.getSession.mockImplementation(async () => {
      if (phase === "focus") return { data: { session: null }, error: { message: "Failed to fetch" } };
      return { data: { session: { access_token: "platform-token" } } };
    });
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(supabaseClient as never);
    vi.mocked(fetchStaffToken).mockResolvedValue(
      encodeFakeToken({ actor_type: "staff", staff_id: "s1", platform_owner: true, org_roles: [], module_access: [] }),
    );

    render(
      <AppShell>
        <p>still working</p>
      </AppShell>,
    );

    await waitFor(() => expect(screen.getByText("AP")).toBeInTheDocument());
    const mintsBeforeFocus = vi.mocked(fetchStaffToken).mock.calls.length;
    phase = "focus";
    window.dispatchEvent(new Event("focus"));

    await waitFor(() => expect(supabaseClient.auth.getSession.mock.calls.length).toBeGreaterThan(1));
    expect(vi.mocked(fetchStaffToken).mock.calls.length).toBe(mintsBeforeFocus);
    expect(supabaseClient.auth.signOut).not.toHaveBeenCalled();
    expect(assignSpy).not.toHaveBeenCalled();
  });

  async function renderLiveSession() {
    const supabaseClient = mockSupabase({
      staffRow: { full_name: "Owner Person", platform_owner: true },
      orgTierRows: [],
      organizations: [],
    });
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(supabaseClient as never);
    vi.mocked(fetchStaffToken).mockResolvedValue(
      encodeFakeToken({ actor_type: "staff", staff_id: "s1", platform_owner: true, org_roles: [], module_access: [] }),
    );
    const view = render(
      <AppShell>
        <p>page content</p>
      </AppShell>,
    );
    await waitFor(() => expect(screen.getByText("OP")).toBeInTheDocument());
    return { supabaseClient, ...view };
  }

  it("signs out after an hour with no pointer, key, or navigation", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { supabaseClient } = await renderLiveSession();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(59 * 60 * 1000);
      });
      expect(supabaseClient.auth.signOut).not.toHaveBeenCalled();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(60 * 1000);
      });

      await waitFor(() => expect(supabaseClient.auth.signOut).toHaveBeenCalledTimes(1));
      expect(assignSpy).toHaveBeenCalledWith("/login");
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(["pointerdown", "pointermove", "keydown"] as const)(
    "stays signed in when %s resets the idle hour",
    async (eventName) => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        const { supabaseClient } = await renderLiveSession();

        await act(async () => {
          await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
        });
        window.dispatchEvent(eventName === "keydown" ? new KeyboardEvent("keydown", { key: "a" }) : new Event(eventName));

        await act(async () => {
          await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
        });
        expect(supabaseClient.auth.signOut).not.toHaveBeenCalled();

        await act(async () => {
          await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
        });
        await waitFor(() => expect(supabaseClient.auth.signOut).toHaveBeenCalledTimes(1));
        expect(assignSpy).toHaveBeenCalledWith("/login");
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it("does not treat window focus as activity", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { supabaseClient } = await renderLiveSession();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
      });
      window.dispatchEvent(new Event("focus"));

      await act(async () => {
        await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
      });
      await waitFor(() => expect(supabaseClient.auth.signOut).toHaveBeenCalledTimes(1));
      expect(assignSpy).toHaveBeenCalledWith("/login");
    } finally {
      vi.useRealTimers();
    }
  });

  it("stays signed in when in-app navigation resets the idle hour", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { supabaseClient, rerender } = await renderLiveSession();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
      });
      pathnameRef.current = "/youth-republic/drives";
      rerender(
        <AppShell>
          <p>page content</p>
        </AppShell>,
      );

      await act(async () => {
        await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
      });
      expect(supabaseClient.auth.signOut).not.toHaveBeenCalled();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
      });
      await waitFor(() => expect(supabaseClient.auth.signOut).toHaveBeenCalledTimes(1));
      expect(assignSpy).toHaveBeenCalledWith("/login");
    } finally {
      vi.useRealTimers();
    }
  });
});
