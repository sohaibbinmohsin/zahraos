import { screen, waitFor } from "@testing-library/react";
import { renderWithSwr } from "@/tests/renderWithSwr";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import YouthRepublicHoursPage from "./page";
import { AdjustHoursDrawer } from "@/components/youth-republic/AdjustHoursDrawer";
import { getBrowserSupabaseClient } from "@/lib/supabase/browserClient";
import { fetchStaffToken } from "@/lib/staffToken";
import * as youthRepublicFunctions from "@/lib/youthRepublicFunctions";
import * as shell from "@/components/shell/AppShell";
import { useStaffPermissions, type StaffPermissions } from "@/components/shell/useStaffPermissions";
import * as platformFunctions from "@/lib/platformFunctions";

vi.mock("@/lib/supabase/browserClient");
vi.mock("@/lib/staffToken");
vi.mock("@/lib/youthRepublicFunctions");
vi.mock("@/components/shell/useStaffPermissions", () => ({
  useStaffPermissions: vi.fn(),
}));
vi.mock("@/lib/platformFunctions", () => ({
  decideHoursApproval: vi.fn(),
  commitHoursApproval: vi.fn(),
}));
vi.mock("@/components/shell/AppShell", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/shell/AppShell")>();
  return { ...actual, useSelectedOrg: vi.fn(), useShellStaffToken: vi.fn(), useShellAccessToken: vi.fn() };
});

const allPerms: StaffPermissions = {
  canAccessDashboard: true,
  canViewDrives: true,
  canCreateDrives: true,
  canPublishDrives: true,
  canViewApplications: true,
  canTriageApplications: true,
  canViewHours: true,
  canApproveHours: true,
  canViewVolunteers: true,
  canVerifyIdentity: false,
  canViewOrganization: true,
  canManageTeam: true,
  canManageOrgProfile: true,
  canCreateChapters: true,
  canEditChapter: () => true,
  canViewInquiries: true,
  isChapterScoped: false,
  scopedChapterIds: null,
  hasChapterPermission: () => true,
};

describe("YouthRepublicHoursPage", () => {
  beforeEach(() => {
    vi.mocked(shell.useSelectedOrg).mockReturnValue("org-1");
    vi.mocked(shell.useShellStaffToken).mockReturnValue("staff-jwt");
    vi.mocked(shell.useShellAccessToken).mockReturnValue("platform-token");
    vi.mocked(platformFunctions.decideHoursApproval).mockResolvedValue({
      decisions: [{ id: "ah-1", canApprove: true }, { id: "ah-2", canApprove: true }],
    });
    vi.mocked(platformFunctions.commitHoursApproval).mockResolvedValue({ activityHoursId: "ah-1" });
    vi.mocked(useStaffPermissions).mockReturnValue(allPerms);
    vi.mocked(getBrowserSupabaseClient).mockReturnValue({
      auth: { getSession: vi.fn().mockResolvedValue({ data: { session: { access_token: "platform-token" } } }) },
    } as never);
    vi.mocked(fetchStaffToken).mockResolvedValue("staff-jwt");
    vi.mocked(youthRepublicFunctions.listActivityHours).mockResolvedValue({
      activity: [{
        id: "ah-1", volunteerName: "Aisha Khan", opportunityName: "Beach Cleanup", activityType: "environment",
        role: "Lead", activityDate: "2026-02-01", hoursSubmitted: 5, hoursVerified: null,
        verificationStatus: "recorded", adminNotes: null,
      }],
      total: 1,
    });
    vi.mocked(youthRepublicFunctions.listOpportunities).mockResolvedValue({
      opportunities: [{ id: "opp-1", name: "Beach Cleanup", orgName: "Green Org", orgLogoUrl: null, type: "environment", city: "Karachi", online: false, computedStatus: "open", description: "Clean the shore", capacity: 20, filledCount: 3, applicationDeadline: null, activityStartAt: null, activityEndAt: null, deactivatedAt: null }],
      total: 1,
      facets: { cities: [], orgs: [] },
    });
    vi.mocked(youthRepublicFunctions.listParticipationForOpportunity).mockResolvedValue({
      applicants: [],
      participants: [{ participationId: "p-1", volunteerId: "vol-1", volunteerName: "Aisha Khan", status: "participating" }],
    });
    vi.mocked(youthRepublicFunctions.verifyHours).mockReset();
    vi.mocked(youthRepublicFunctions.bulkAssignHours).mockReset();
  });

  it("lists activity hours and verifies a row when Verify is clicked, passing the required decision field", async () => {
    const user = userEvent.setup();

    renderWithSwr(<YouthRepublicHoursPage />);

    expect(await screen.findByText("Aisha Khan")).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Verify" }));

    await waitFor(() => {
      expect(platformFunctions.commitHoursApproval).toHaveBeenCalledWith(
        { organizationId: "org-1", activityHoursId: "ah-1", decision: "verified", hoursVerified: 5 },
        "platform-token",
      );
      expect(youthRepublicFunctions.verifyHours).not.toHaveBeenCalled();
    });
  });

  it("opens with the status filter on Pending Review and still shows a 'recorded' shift log", async () => {
    renderWithSwr(<YouthRepublicHoursPage />);

    const filter = await screen.findByRole("combobox", { name: "Filter by status" });
    expect(filter).toHaveTextContent("Pending Review");
    // ah-1's verificationStatus is "recorded" — the Pending Review filter
    // must treat that as pending (regression: it previously matched only the
    // exact "recorded"/"pending" string and hid the row).
    expect(screen.getByText("Aisha Khan")).toBeInTheDocument();
  });

  it("keeps the bulk-assign form hidden until its button is clicked, then shows it in a modal", async () => {
    renderWithSwr(<YouthRepublicHoursPage />);
    await screen.findByText("Aisha Khan");

    expect(screen.queryByLabelText("Opportunity / drive")).not.toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /Bulk-Assign Hours/ }));

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByLabelText("Opportunity / drive")).toBeInTheDocument();
  });

  it("shows a spinner and loading label on the Verify button while the server call is in flight", async () => {
    let resolve: (v: { activityHoursId: string }) => void = () => {};
    vi.mocked(platformFunctions.commitHoursApproval).mockImplementation(
      () => new Promise((r) => { resolve = r; }),
    );
    const user = userEvent.setup();

    renderWithSwr(<YouthRepublicHoursPage />);
    await user.click(await screen.findByRole("button", { name: "Verify" }));

    const busy = await screen.findByRole("button", { name: /Accrediting/ });
    expect(busy).toHaveAttribute("aria-busy", "true");

    resolve({ activityHoursId: "ah-1" });
    await waitFor(() => expect(platformFunctions.commitHoursApproval).toHaveBeenCalled());
  });

  it("loads participants for the selected opportunity so bulk-assign can offer them", async () => {
    renderWithSwr(<YouthRepublicHoursPage />);

    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /Bulk-Assign Hours/ }));

    await user.click(await screen.findByRole("combobox", { name: "Opportunity / drive" }));
    await user.click(await screen.findByRole("option", { name: "Beach Cleanup" }));

    await waitFor(() => {
      expect(youthRepublicFunctions.listParticipationForOpportunity).toHaveBeenCalledWith(
        { organizationId: "org-1", opportunityId: "opp-1" },
        "staff-jwt",
      );
    });
  });

  it("renders AccessDeniedGate when user lacks hours viewing permissions", () => {
    vi.mocked(useStaffPermissions).mockReturnValue({ ...allPerms, canViewHours: false });
    renderWithSwr(<YouthRepublicHoursPage />);

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Access Denied/i })).toBeInTheDocument();
    expect(screen.getByText(/Hours/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to Dashboard" })).toHaveAttribute("href", "/youth-republic/dashboard");
  });

  describe("action button permissions gating", () => {
    it("hides Bulk-Assign Hours button when user lacks canApproveHours", async () => {
      vi.mocked(useStaffPermissions).mockReturnValue({
        ...allPerms,
        canApproveHours: false,
      });
      renderWithSwr(<YouthRepublicHoursPage />);

      expect(await screen.findByText("Aisha Khan")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Bulk-Assign Hours/i })).not.toBeInTheDocument();
    });

    it("tells a member without a Youth Republic id to contact an admin", async () => {
      vi.mocked(platformFunctions.decideHoursApproval).mockResolvedValue({
        decisions: [{ id: "ah-1", canApprove: false }],
        volunteerIdRequired: true,
      });
      renderWithSwr(<YouthRepublicHoursPage />);

      expect(await screen.findByRole("status")).toHaveTextContent(
        "Contact an admin to add your Youth Republic id before you can verify hours.",
      );
      expect(screen.queryByRole("button", { name: "Verify" })).not.toBeInTheDocument();
    });

    it("hides Verify and Adjust Hours on a row the approval chain does not assign to this person", async () => {
      vi.mocked(platformFunctions.decideHoursApproval).mockResolvedValue({
        decisions: [{ id: "ah-1", canApprove: false }],
      });
      renderWithSwr(<YouthRepublicHoursPage />);

      expect(await screen.findByText("Aisha Khan")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Verify" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Adjust Hours" })).not.toBeInTheDocument();
      expect(screen.getByText("Read-only")).toBeInTheDocument();
    });

    it("hides row actions (Verify, Adjust Hours) and renders Read-only badge when user lacks canApproveHours", async () => {
      vi.mocked(useStaffPermissions).mockReturnValue({
        ...allPerms,
        canApproveHours: false,
      });
      renderWithSwr(<YouthRepublicHoursPage />);

      expect(await screen.findByText("Aisha Khan")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Verify" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Adjust Hours" })).not.toBeInTheDocument();
      expect(screen.getByText("Read-only")).toBeInTheDocument();
    });

    it("hides save button in AdjustHoursDrawer when canApprove is false", () => {
      renderWithSwr(
        <AdjustHoursDrawer
          activityRow={{
            id: "ah-1",
            volunteerName: "Aisha Khan",
            opportunityName: "Beach Cleanup",
            activityDate: "2026-02-01",
            hoursSubmitted: 5,
            hoursVerified: null,
            verificationStatus: "pending",
            activityType: "community",
            role: "Lead",
            adminNotes: null,
          }}
          isOpen={true}
          onClose={vi.fn()}
          onSave={vi.fn()}
          canApprove={false}
        />
      );

      expect(screen.getByRole("dialog")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Approve & Accredit Hours/i })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Reject Shift/i })).not.toBeInTheDocument();
    });

    it("loads and displays submitted shift photo in AdjustHoursDrawer with lightbox preview", async () => {
      vi.mocked(youthRepublicFunctions.getAttachment).mockResolvedValue({
        url: "https://signed.example/shift-photo.jpg",
      });
      const user = userEvent.setup();

      renderWithSwr(
        <AdjustHoursDrawer
          activityRow={{
            id: "ah-1",
            volunteerName: "Sohaib",
            opportunityName: "Winter Warmth Drive",
            activityDate: "2026-12-03",
            hoursSubmitted: 2,
            hoursVerified: null,
            verificationStatus: "pending",
            activityType: "community",
            role: "Drive Volunteer",
            note: "Collected donations at gate 2",
            adminNotes: null,
            photoAttachmentIds: ["att-photo-1"],
          }}
          isOpen={true}
          onClose={vi.fn()}
          onSave={vi.fn()}
          canApprove={true}
          staffToken="staff-jwt"
        />,
      );

      expect(screen.getByText("Collected donations at gate 2")).toBeInTheDocument();
      const img = await screen.findByRole("img", { name: "Submitted shift photo" });
      expect(img).toHaveAttribute("src", "https://signed.example/shift-photo.jpg");
      expect(youthRepublicFunctions.getAttachment).toHaveBeenCalledWith(
        { attachmentId: "att-photo-1" },
        "staff-jwt",
      );

      await user.click(screen.getByRole("button", { name: "View submitted shift photo" }));
      expect(screen.getByRole("dialog", { name: "Submitted shift photo preview" })).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Close photo preview" }));
      expect(screen.queryByRole("dialog", { name: "Submitted shift photo preview" })).not.toBeInTheDocument();
    });

    it("renders volunteerCode and filters activity hours by volunteerCode search", async () => {
      vi.mocked(youthRepublicFunctions.listActivityHours).mockResolvedValue({
        activity: [
          {
            id: "ah-1",
            volunteerCode: "YR-2026-000053",
            volunteerName: "Sohaib Bin Mohsin",
            opportunityName: "Tree Plantation",
            activityType: "environment",
            role: "Planter",
            activityDate: "2026-02-01",
            hoursSubmitted: 4,
            hoursVerified: null,
            verificationStatus: "pending",
            adminNotes: null,
          },
          {
            id: "ah-2",
            volunteerCode: "YR-2026-000099",
            volunteerName: "Sohaib Bin Mohsin",
            opportunityName: "Tree Plantation",
            activityType: "environment",
            role: "Planter",
            activityDate: "2026-02-01",
            hoursSubmitted: 4,
            hoursVerified: null,
            verificationStatus: "pending",
            adminNotes: null,
          },
        ],
        total: 2,
      });

      const user = userEvent.setup();
      renderWithSwr(<YouthRepublicHoursPage />);

      expect(await screen.findByText("YR-2026-000053")).toBeInTheDocument();
      expect(screen.getByText("YR-2026-000099")).toBeInTheDocument();

      const searchInput = screen.getByPlaceholderText(/Search volunteer name, ID or drive/i);
      await user.type(searchInput, "000053");

      expect(screen.getByText("YR-2026-000053")).toBeInTheDocument();
      expect(screen.queryByText("YR-2026-000099")).not.toBeInTheDocument();
    });

    it("paginates through activity hours with Next and Previous controls and resets offset on filter change", async () => {
      vi.mocked(youthRepublicFunctions.listActivityHours).mockImplementation(async (payload) => {
        const offset = payload.offset ?? 0;
        if (offset === 0) {
          return {
            activity: Array.from({ length: 25 }, (_, i) => ({
              id: `ah-${i + 1}`,
              volunteerName: `Volunteer ${i + 1}`,
              opportunityName: "Beach Cleanup",
              activityType: "environment",
              role: "General Volunteer",
              activityDate: "2026-02-01",
              hoursSubmitted: 2,
              hoursVerified: null,
              verificationStatus: "pending",
              adminNotes: null,
            })),
            total: 30,
          };
        }
        return {
          activity: Array.from({ length: 5 }, (_, i) => ({
            id: `ah-${26 + i}`,
            volunteerName: `Volunteer ${26 + i}`,
            opportunityName: "Beach Cleanup",
            activityType: "environment",
            role: "General Volunteer",
            activityDate: "2026-02-01",
            hoursSubmitted: 2,
            hoursVerified: null,
            verificationStatus: "pending",
            adminNotes: null,
          })),
          total: 30,
        };
      });

      const user = userEvent.setup();
      renderWithSwr(<YouthRepublicHoursPage />);

      expect(await screen.findByText("Volunteer 1")).toBeInTheDocument();
      expect(screen.getByText("Showing 1–25 of 30")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Next" })).toBeEnabled();

      await user.click(screen.getByRole("button", { name: "Next" }));

      expect(await screen.findByText("Volunteer 26")).toBeInTheDocument();
      expect(screen.getByText("Showing 26–30 of 30")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Previous" })).toBeEnabled();

      // Changing status filter resets back to page 1 (offset 0)
      await user.click(screen.getByRole("combobox", { name: "Filter by status" }));
      await user.click(screen.getByRole("option", { name: "Verified & Accredited" }));

      await waitFor(() => {
        expect(youthRepublicFunctions.listActivityHours).toHaveBeenLastCalledWith(
          expect.objectContaining({ offset: 0, limit: 25, verificationStatus: "verified" }),
          "staff-jwt",
        );
      });
    });
  });
});

