import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";

const invite = vi.fn().mockResolvedValue({ staffId: "s9", invitationId: "i9", temporaryPassword: "Rizq-Abcd-2345!" });
const searchYouthRepublicMembers = vi.fn();
const refresh = vi.fn();
const showToast = vi.fn();
vi.mock("@/lib/platformFunctions", () => ({
  inviteStaffMember: (...a: unknown[]) => invite(...a),
  searchYouthRepublicMembers: (...a: unknown[]) => searchYouthRepublicMembers(...a),
}));
vi.mock("@/components/shell/ToastContext", () => ({ useToast: () => ({ showToast }) }));
vi.mock("@/components/team/TeamAccessProvider", () => ({
  useTeamAccess: () => ({
    organizationId: "org-1",
    accessToken: "access-token",
    moduleId: "mod-1",
    roles: [
      { id: "r1", name: "Operations Lead", isSystem: true, description: "", permissionKeys: [] },
      { id: "r2", name: "Auditor", isSystem: true, description: "", permissionKeys: [] },
    ],
    chapters: [{ id: "c1", name: "Lahore Chapter", city: "Lahore", status: "active" }],
    refresh,
  }),
}));

import { InviteMemberDrawer } from "./InviteMemberDrawer";

describe("InviteMemberDrawer", () => {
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

  it("creates the member, then reveals the temporary password instead of closing", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<InviteMemberDrawer open onClose={onClose} />);

    await user.type(screen.getByLabelText(/Full Name/i), "Tariq Mehmood");
    await user.type(screen.getByLabelText(/Work Email/i), "tariq@x.org");
    expect(screen.getByLabelText("Youth Republic ID")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Create Member" }));

    await waitFor(() => expect(invite).toHaveBeenCalledTimes(1));
    const [payload, token] = invite.mock.calls[0];
    expect(token).toBe("access-token");
    expect(payload).toMatchObject({
      organizationId: "org-1", fullName: "Tariq Mehmood", email: "tariq@x.org", expiresAt: null,
    });
    // No email/2FA fields any more.
    expect(payload).not.toHaveProperty("sendActivationEmail");
    expect(payload).not.toHaveProperty("enforce2fa");
    expect(payload).not.toHaveProperty("youthRepublicVolunteerCode");
    expect(payload.roles).toHaveLength(1);
    expect(payload.roles[0]).toMatchObject({ roleId: "r1", scopeKind: "org_wide" });
    expect(refresh).toHaveBeenCalled();

    // Stays open on the success view showing the credentials.
    expect(onClose).not.toHaveBeenCalled();
    expect(await screen.findByText("Rizq-Abcd-2345!")).toBeInTheDocument();
    expect(screen.getByText("tariq@x.org")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("sends the chosen Access-expires date in the payload", async () => {
    const user = userEvent.setup();
    render(<InviteMemberDrawer open onClose={vi.fn()} />);

    await user.type(screen.getByLabelText(/Full Name/i), "Tariq Mehmood");
    await user.type(screen.getByLabelText(/Work Email/i), "tariq@x.org");
    await user.type(screen.getByLabelText("Access expires"), "2026-12-31");
    await user.click(screen.getByRole("button", { name: "Create Member" }));

    await waitFor(() => expect(invite).toHaveBeenCalledTimes(1));
    expect(invite.mock.calls[0][0].expiresAt).toBe("2026-12-31");
  });

  it("blocks submit with no name/email", async () => {
    const user = userEvent.setup();
    render(<InviteMemberDrawer open onClose={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Create Member" }));
    expect(invite).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith("Please enter the member's full name and work email.", "error");
  });

  it("searches verified Youth Republic members, selects from dropdown, and sends volunteerCode on submit", async () => {
    const user = userEvent.setup();
    render(<InviteMemberDrawer open onClose={vi.fn()} />);

    await user.type(screen.getByLabelText(/Full Name/i), "Zainab Tariq");
    await user.type(screen.getByLabelText(/Work Email/i), "zainab@x.org");

    const yrInput = screen.getByLabelText("Youth Republic ID");
    await user.type(yrInput, "Za");

    await waitFor(() => {
      expect(searchYouthRepublicMembers).toHaveBeenCalledWith(
        { organizationId: "org-1", query: "Za" },
        "access-token",
      );
    });

    await waitFor(() => expect(screen.getByRole("listbox")).toBeInTheDocument());
    expect(screen.getByText("YR-2026-000100")).toBeInTheDocument();

    await user.click(screen.getByRole("option"));

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(yrInput).toHaveValue("Zainab Tariq (YR-2026-000100)");
    expect(screen.getByText("Verified YR Member")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Create Member" }));

    await waitFor(() => expect(invite).toHaveBeenCalledTimes(1));
    expect(invite.mock.calls[0][0].youthRepublicVolunteerCode).toBe("YR-2026-000100");
  });

  it("shows empty verified-member state and blocks submit when an unverified search query is not selected", async () => {
    const user = userEvent.setup();
    searchYouthRepublicMembers.mockResolvedValueOnce({ members: [] });
    render(<InviteMemberDrawer open onClose={vi.fn()} />);

    await user.type(screen.getByLabelText(/Full Name/i), "Pending Member");
    await user.type(screen.getByLabelText(/Work Email/i), "pending@x.org");
    await user.type(screen.getByLabelText("Youth Republic ID"), "PendingUser");

    await waitFor(() => {
      expect(
        screen.getByText("No active verified members found matching 'PendingUser'"),
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Create Member" }));

    expect(invite).not.toHaveBeenCalled();
    expect(
      screen.getByText("Please select a verified Youth Republic member from the search results, or leave blank."),
    ).toBeInTheDocument();
  });

  it("allows clearing a selected Youth Republic member before creating", async () => {
    const user = userEvent.setup();
    render(<InviteMemberDrawer open onClose={vi.fn()} />);

    await user.type(screen.getByLabelText(/Full Name/i), "Tariq Mehmood");
    await user.type(screen.getByLabelText(/Work Email/i), "tariq@x.org");
    await user.type(screen.getByLabelText("Youth Republic ID"), "Zainab");

    await waitFor(() => expect(screen.getByRole("option")).toBeInTheDocument());
    await user.click(screen.getByRole("option"));
    expect(screen.getByText("Verified YR Member")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Clear selected Youth Republic member/i }));
    expect(screen.queryByText("Verified YR Member")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Youth Republic ID")).toHaveValue("");

    await user.click(screen.getByRole("button", { name: "Create Member" }));
    await waitFor(() => expect(invite).toHaveBeenCalledTimes(1));
    expect(invite.mock.calls[0][0]).not.toHaveProperty("youthRepublicVolunteerCode");
  });

  it("shows an inline loading spinner while searching and anchors the dropdown directly below the input", async () => {
    const user = userEvent.setup();
    let resolveSearch!: (val: { members: Array<{ volunteerCode: string; fullName: string; email: string; avatarUrl: null }> }) => void;
    searchYouthRepublicMembers.mockImplementationOnce(
      () => new Promise((resolve) => { resolveSearch = resolve; }),
    );

    render(<InviteMemberDrawer open onClose={vi.fn()} />);

    const yrInput = screen.getByLabelText("Youth Republic ID");
    await user.type(yrInput, "So");

    // Spinner appears inside the field immediately while debouncing / fetching
    expect(screen.getByRole("status", { name: /Searching verified members/i })).toBeInTheDocument();
    expect(yrInput).toHaveAttribute("aria-busy", "true");

    await waitFor(() => expect(searchYouthRepublicMembers).toHaveBeenCalledTimes(1));

    resolveSearch({
      members: [
        {
          volunteerCode: "YR-2026-000001",
          fullName: "Sohaib Bin Mohsin",
          email: "sohaib@example.com",
          avatarUrl: null,
        },
      ],
    });

    await waitFor(() => expect(screen.getByRole("listbox")).toBeInTheDocument());
    expect(screen.queryByRole("status", { name: /Searching verified members/i })).not.toBeInTheDocument();
    expect(yrInput).not.toHaveAttribute("aria-busy");

    // Dropdown shares the input's relative wrapper (not the outer form-group containing helper text)
    const listbox = screen.getByRole("listbox");
    const helperText = screen.getByText(/Optional\. Leave blank/i);
    expect(listbox.parentElement).toBe(yrInput.parentElement);
    expect(listbox.parentElement).not.toContainElement(helperText);
  });
});
