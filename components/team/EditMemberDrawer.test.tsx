import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";

const updateAccess = vi.fn().mockResolvedValue({ staffId: "m1" });
const removeMember = vi.fn().mockResolvedValue({ staffId: "m1" });
const issuePassword = vi.fn().mockResolvedValue({ staffId: "m1", temporaryPassword: "Rizq-Abcd-2345!" });
const searchYouthRepublicMembers = vi.fn();
const refresh = vi.fn();
const showToast = vi.fn();
vi.mock("@/lib/platformFunctions", () => ({
  updateStaffAccess: (...a: unknown[]) => updateAccess(...a),
  removeStaffMember: (...a: unknown[]) => removeMember(...a),
  issueStaffTemporaryPassword: (...a: unknown[]) => issuePassword(...a),
  searchYouthRepublicMembers: (...a: unknown[]) => searchYouthRepublicMembers(...a),
}));
vi.mock("@/components/shell/ToastContext", () => ({ useToast: () => ({ showToast }) }));
vi.mock("@/components/team/TeamAccessProvider", () => ({
  useTeamAccess: () => ({
    organizationId: "org-1",
    accessToken: "access-token",
    roles: [
      { id: "r1", name: "Operations Lead", isSystem: true, description: "", permissionKeys: ["opportunities:write"] },
      { id: "r2", name: "Auditor", isSystem: true, description: "", permissionKeys: ["applications:read", "hours:read"] },
    ],
    chapters: [
      { id: "c1", name: "Lahore Chapter", city: "Lahore", status: "active" },
      { id: "c2", name: "Karachi Chapter", city: "Karachi", status: "active" },
    ],
    members: [
      {
        id: "m1",
        fullName: "Amina Malik",
        email: "amina@x.org",
        status: "active",
        lastActiveLabel: "—",
        enforce2fa: true,
        expiresAt: "2027-06-30T00:00:00Z",
        assignments: [
          {
            id: "a1",
            roleId: "r1",
            roleName: "Operations Lead",
            scopeKind: "org_wide",
            chapterId: null,
            scopeLabel: "National / All Chapters",
          },
        ],
      },
      {
        id: "m2",
        fullName: "Bilal Khan",
        email: "bilal@x.org",
        status: "active",
        lastActiveLabel: "—",
        enforce2fa: true,
        expiresAt: null,
        youthRepublicVolunteerCode: "YR-2026-000222",
        assignments: [
          {
            id: "a2",
            roleId: "r1",
            roleName: "Operations Lead",
            scopeKind: "chapter",
            chapterId: "c1",
            scopeLabel: "Lahore Chapter",
          },
          {
            id: "a3",
            roleId: "r1",
            roleName: "Operations Lead",
            scopeKind: "chapter",
            chapterId: "c2",
            scopeLabel: "Karachi Chapter",
          },
        ],
      },
    ],
    refresh,
  }),
}));

import { EditMemberDrawer } from "./EditMemberDrawer";

describe("EditMemberDrawer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    searchYouthRepublicMembers.mockResolvedValue({
      members: [
        {
          volunteerCode: "YR-2026-000100",
          fullName: "Zainab Tariq",
          email: "zainab@example.com",
          avatarUrl: "https://example.com/zainab.png",
        },
      ],
    });
  });

  it("preloads the member's assignments and saves changes", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<EditMemberDrawer memberId="m1" onClose={onClose} />);
    expect(screen.getByText("Amina Malik")).toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "Account Access Status" }));
    await user.click(screen.getByRole("option", { name: "Pending Invitation" }));
    await user.click(screen.getByRole("button", { name: /Save Changes/i }));

    await waitFor(() => expect(updateAccess).toHaveBeenCalledTimes(1));
    const [payload] = updateAccess.mock.calls[0];
    expect(payload).toMatchObject({ staffId: "m1", organizationId: "org-1", status: "invited" });
    expect(payload.roles[0]).toMatchObject({ roleId: "r1", scopeKind: "org_wide" });
    expect(refresh).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("preloads the member's expiry date and sends it in the payload", async () => {
    const user = userEvent.setup();
    render(<EditMemberDrawer memberId="m1" onClose={vi.fn()} />);
    expect(screen.getByLabelText("Access expires")).toHaveValue("2027-06-30");

    await user.clear(screen.getByLabelText("Access expires"));
    await user.type(screen.getByLabelText("Access expires"), "2028-01-15");
    await user.click(screen.getByRole("button", { name: /Save Changes/i }));

    await waitFor(() => expect(updateAccess).toHaveBeenCalledTimes(1));
    expect(updateAccess.mock.calls[0][0].expiresAt).toBe("2028-01-15");
  });

  it("sends expiresAt null when the field is cleared", async () => {
    const user = userEvent.setup();
    render(<EditMemberDrawer memberId="m1" onClose={vi.fn()} />);
    await user.clear(screen.getByLabelText("Access expires"));
    await user.click(screen.getByRole("button", { name: /Save Changes/i }));

    await waitFor(() => expect(updateAccess).toHaveBeenCalledTimes(1));
    expect(updateAccess.mock.calls[0][0].expiresAt).toBeNull();
  });

  it("issues a new temporary password and shows it once", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<EditMemberDrawer memberId="m1" onClose={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Issue new temporary password" }));
    await waitFor(() => expect(issuePassword).toHaveBeenCalledWith(
      { staffId: "m1", organizationId: "org-1" },
      "access-token",
    ));
    expect(await screen.findByText("Rizq-Abcd-2345!")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Issue new temporary password" })).not.toBeInTheDocument();
  });

  it("removes the member after confirm", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<EditMemberDrawer memberId="m1" onClose={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: /Remove from Team/i }));
    await waitFor(() =>
      expect(removeMember).toHaveBeenCalledWith(
        { staffId: "m1", organizationId: "org-1" },
        "access-token",
      ),
    );
  });

  it("persists chapter-scoped assignments with chapterId and scopeLabel", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<EditMemberDrawer memberId="m1" onClose={onClose} />);

    await user.click(screen.getByLabelText("Specific Chapters"));
    await user.click(screen.getByRole("combobox", { name: "Add Chapter" }));
    await user.click(screen.getByRole("option", { name: "Lahore Chapter" }));
    await user.click(screen.getByRole("button", { name: /Save Changes/i }));

    await waitFor(() => expect(updateAccess).toHaveBeenCalledTimes(1));
    const [payload] = updateAccess.mock.calls[0];
    expect(payload.roles[0]).toEqual({
      roleId: "r1",
      scopeKind: "chapter",
      chapterId: "c1",
      scopeLabel: "Lahore Chapter",
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("groups multi-chapter assignments for the same role into a single row and displays chips", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<EditMemberDrawer memberId="m2" onClose={onClose} />);
    expect(screen.getByText("Bilal Khan")).toBeInTheDocument();

    // Preloads existing Youth Republic ID without auto-searching
    expect(screen.getByLabelText("Youth Republic ID")).toHaveValue("YR-2026-000222");
    expect(searchYouthRepublicMembers).not.toHaveBeenCalled();

    // Verify chips for both chapters are rendered
    expect(screen.getByText("Lahore Chapter")).toBeInTheDocument();
    expect(screen.getByText("Karachi Chapter")).toBeInTheDocument();

    // Verify only ONE role selector is rendered for this role
    expect(screen.getAllByRole("combobox", { name: "Role" })).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: /Save Changes/i }));
    await waitFor(() => expect(updateAccess).toHaveBeenCalledTimes(1));
    const [payload] = updateAccess.mock.calls[0];
    expect(payload.youthRepublicVolunteerCode).toBe("YR-2026-000222");
    expect(payload.roles).toEqual([
      { roleId: "r1", scopeKind: "chapter", chapterId: "c1", scopeLabel: "Lahore Chapter" },
      { roleId: "r1", scopeKind: "chapter", chapterId: "c2", scopeLabel: "Karachi Chapter" },
    ]);
  });

  it("searches verified Youth Republic members and saves the selected volunteerCode", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<EditMemberDrawer memberId="m1" onClose={onClose} />);

    const yrInput = screen.getByLabelText("Youth Republic ID");
    await user.type(yrInput, "Zainab");

    await waitFor(() => {
      expect(searchYouthRepublicMembers).toHaveBeenCalledWith(
        { organizationId: "org-1", query: "Zainab" },
        "access-token",
      );
    });

    await waitFor(() => expect(screen.getByRole("option")).toBeInTheDocument());
    await user.click(screen.getByRole("option"));

    expect(yrInput).toHaveValue("Zainab Tariq (YR-2026-000100)");
    expect(screen.getByText("Verified YR Member")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Save Changes/i }));
    await waitFor(() => expect(updateAccess).toHaveBeenCalledTimes(1));
    expect(updateAccess.mock.calls[0][0].youthRepublicVolunteerCode).toBe("YR-2026-000100");
    expect(onClose).toHaveBeenCalled();
  });

  it("allows clearing an existing Youth Republic ID to unlink it", async () => {
    const user = userEvent.setup();
    render(<EditMemberDrawer memberId="m2" onClose={vi.fn()} />);

    const yrInput = screen.getByLabelText("Youth Republic ID");
    expect(yrInput).toHaveValue("YR-2026-000222");
    await user.clear(yrInput);

    await user.click(screen.getByRole("button", { name: /Save Changes/i }));
    await waitFor(() => expect(updateAccess).toHaveBeenCalledTimes(1));
    expect(updateAccess.mock.calls[0][0].youthRepublicVolunteerCode).toBe("");
  });

  it("blocks saving when a non-empty search query has no selected verified member", async () => {
    const user = userEvent.setup();
    searchYouthRepublicMembers.mockResolvedValueOnce({ members: [] });
    render(<EditMemberDrawer memberId="m1" onClose={vi.fn()} />);

    await user.type(screen.getByLabelText("Youth Republic ID"), "Unverified");
    await waitFor(() => {
      expect(
        screen.getByText("No active verified members found matching 'Unverified'"),
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /Save Changes/i }));
    expect(updateAccess).not.toHaveBeenCalled();
    expect(
      screen.getByText("Please select a verified Youth Republic member from the search results, or leave blank."),
    ).toBeInTheDocument();
  });
});
