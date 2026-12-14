import { screen, waitFor, within } from "@testing-library/react";
import { renderWithSwr } from "@/tests/renderWithSwr";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import YouthRepublicApplicationsPage from "./page";
import { getBrowserSupabaseClient } from "@/lib/supabase/browserClient";
import { fetchStaffToken } from "@/lib/staffToken";
import * as youthRepublicFunctions from "@/lib/youthRepublicFunctions";
import type { ApplicationListRow } from "@/lib/youthRepublicFunctions";
import type { FormDefinition } from "@/lib/forms";
import * as shell from "@/components/shell/AppShell";
import { ToastProvider } from "@/components/shell/ToastContext";
import { useStaffPermissions, type StaffPermissions } from "@/components/shell/useStaffPermissions";

const navigation = vi.hoisted(() => ({
  params: new URLSearchParams(),
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => navigation.params,
}));
vi.mock("@/lib/supabase/browserClient");
vi.mock("@/lib/staffToken");
vi.mock("@/lib/youthRepublicFunctions");
vi.mock("@/components/shell/useStaffPermissions", () => ({
  useStaffPermissions: vi.fn(),
}));
vi.mock("@/components/shell/AppShell", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/shell/AppShell")>();
  return { ...actual, useSelectedOrg: vi.fn(), useShellStaffToken: vi.fn() };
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

function application(over: Partial<ApplicationListRow> & Pick<ApplicationListRow, "id" | "volunteerId" | "opportunityId" | "opportunityName" | "applicantName">): ApplicationListRow {
  return {
    volunteerName: over.applicantName ?? "Volunteer",
    status: "submitted",
    appliedAt: "2026-01-01T00:00:00Z",
    applicantEmail: "volunteer@example.com",
    applicantPhone: "0300-0000000",
    volunteerStatus: "pending_verification",
    idDocType: "cnic",
    answers: {},
    formSnapshot: null,
    attachmentIdsByField: {},
    ...over,
  };
}

const beachForm: FormDefinition = {
  version: 1,
  fields: [
    { id: "why", type: "short_text", label: "Why do you want to join?" },
    {
      id: "role",
      type: "select",
      label: "Campus role",
      options: [
        { value: "lead", label: "Lead" },
        { value: "member", label: "Member" },
      ],
    },
    {
      id: "shift",
      type: "radio",
      label: "Preferred shift",
      options: [
        { value: "morning", label: "Morning" },
        { value: "evening", label: "Evening" },
      ],
    },
    {
      id: "days",
      type: "multiselect",
      label: "Available days",
      options: [
        { value: "fri", label: "Friday" },
        { value: "sat", label: "Saturday" },
        { value: "sun", label: "Sunday" },
      ],
    },
    { id: "consent", type: "checkbox", label: "I agree to the code of conduct", required: true },
    { id: "cv", type: "file", label: "Upload your CV" },
  ],
};

describe("YouthRepublicApplicationsPage", () => {
  beforeEach(() => {
    navigation.params = new URLSearchParams();
    vi.mocked(shell.useSelectedOrg).mockReturnValue("org-1");
    vi.mocked(shell.useShellStaffToken).mockReturnValue("staff-jwt");
    vi.mocked(useStaffPermissions).mockReturnValue(allPerms);
    vi.mocked(getBrowserSupabaseClient).mockReturnValue({
      auth: { getSession: vi.fn().mockResolvedValue({ data: { session: { access_token: "platform-token" } } }) },
    } as never);
    vi.mocked(fetchStaffToken).mockResolvedValue("staff-jwt");
    vi.mocked(youthRepublicFunctions.listApplications).mockResolvedValue({
      applications: [{
        id: "app-1", volunteerId: "vol-1", volunteerName: "Aisha Khan", opportunityId: "opp-1",
        opportunityName: "Beach Cleanup", status: "submitted", appliedAt: "2026-01-01T00:00:00Z",
        applicantName: "Aisha Khan", applicantEmail: "aisha@example.com", applicantPhone: "0300-1234567",
        volunteerStatus: "pending_verification", idDocType: "cnic",
        answers: {}, formSnapshot: null, attachmentIdsByField: {},
      }],
      total: 1,
    });
    vi.mocked(youthRepublicFunctions.decideApplication).mockReset();
    vi.mocked(youthRepublicFunctions.getOpportunityDetail).mockResolvedValue({
      id: "opp-1",
      name: "Beach Cleanup",
      applicationForm: { version: 1, fields: [] },
    } as never);
  });

  it("lists applications and decides one when a decision button is clicked", async () => {
    vi.mocked(youthRepublicFunctions.listApplications).mockResolvedValue({
      applications: [{
        id: "app-1", volunteerId: "vol-1", volunteerName: "Aisha Khan", opportunityId: "opp-1",
        opportunityName: "Beach Cleanup", status: "submitted", appliedAt: "2026-01-01T00:00:00Z",
        applicantName: "Aisha Khan", applicantEmail: "aisha@example.com", applicantPhone: "0300-1234567",
        volunteerStatus: "active", idDocType: "cnic",
        answers: {}, formSnapshot: null, attachmentIdsByField: {},
      }],
      total: 1,
    });
    vi.mocked(youthRepublicFunctions.decideApplication).mockResolvedValue({ applicationId: "app-1", participationId: "p-1" });
    const user = userEvent.setup();

    renderWithSwr(<YouthRepublicApplicationsPage />);

    expect(await screen.findByText("Aisha Khan")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Select" }));

    await waitFor(() => {
      expect(youthRepublicFunctions.decideApplication).toHaveBeenCalledWith(
        { applicationId: "app-1", decision: "selected" },
        "staff-jwt",
        { organizationId: "org-1" },
      );
    });
  });

  it("blocks selecting an unverified applicant with an error while still allowing waitlist and reject", async () => {
    vi.mocked(youthRepublicFunctions.decideApplication).mockResolvedValue({ applicationId: "app-1", participationId: null });
    const user = userEvent.setup();

    renderWithSwr(
      <ToastProvider>
        <YouthRepublicApplicationsPage />
      </ToastProvider>,
    );

    expect(await screen.findByText("Aisha Khan")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Select" }));

    expect(
      await screen.findByText("Unverified profile applications can only be waitlisted or rejected."),
    ).toBeInTheDocument();
    expect(youthRepublicFunctions.decideApplication).not.toHaveBeenCalled();

    // Opening the review drawer and clicking Select shows the error inside the drawer and keeps it open.
    await user.click(screen.getByRole("button", { name: "Review Answers" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Select" }));
    expect(
      await within(dialog).findByRole("alert"),
    ).toHaveTextContent("Unverified profile applications can only be waitlisted or rejected.");
    expect(youthRepublicFunctions.decideApplication).not.toHaveBeenCalled();

    // Waitlist still works for an unverified applicant.
    await user.click(within(dialog).getByRole("button", { name: "Waitlist" }));
    await waitFor(() => {
      expect(youthRepublicFunctions.decideApplication).toHaveBeenCalledWith(
        { applicationId: "app-1", decision: "waitlisted" },
        "staff-jwt",
        { organizationId: "org-1" },
      );
    });
  });

  it("Reconsider is a local reveal on a decided row — the decision buttons appear and only then hit the server", async () => {
    vi.mocked(youthRepublicFunctions.listApplications).mockResolvedValue({
      applications: [{
        id: "app-2", volunteerId: "vol-2", volunteerName: "Bilal Ahmed", opportunityId: "opp-1",
        opportunityName: "Beach Cleanup", status: "waitlisted", appliedAt: "2026-01-01T00:00:00Z",
        applicantName: "Bilal Ahmed", applicantEmail: "bilal@example.com", applicantPhone: "0300-7654321",
        volunteerStatus: "active",
        answers: {}, formSnapshot: null, attachmentIdsByField: {},
      }],
      total: 1,
    });
    vi.mocked(youthRepublicFunctions.decideApplication).mockResolvedValue({ applicationId: "app-2", participationId: null });
    const user = userEvent.setup();

    renderWithSwr(<YouthRepublicApplicationsPage />);

    // The queue opens on Pending Review by default; widen it to see the
    // already-decided (waitlisted) row.
    await user.click(await screen.findByRole("combobox", { name: "Filter by status" }));
    await user.click(await screen.findByRole("option", { name: "All Application Statuses" }));

    expect(await screen.findByText("Bilal Ahmed")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Select" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();

    // Reconsider only reveals the buttons — no server call yet.
    await user.click(screen.getByRole("button", { name: "Reconsider" }));
    expect(youthRepublicFunctions.decideApplication).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Select" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Waitlist" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reject" })).toBeInTheDocument();

    // Now picking one hits the server.
    await user.click(screen.getByRole("button", { name: "Select" }));
    await waitFor(() => {
      expect(youthRepublicFunctions.decideApplication).toHaveBeenCalledWith(
        { applicationId: "app-2", decision: "selected" },
        "staff-jwt",
        { organizationId: "org-1" },
      );
    });
  });

  it("opens with the status filter defaulted to Pending Review", async () => {
    renderWithSwr(<YouthRepublicApplicationsPage />);

    const filter = await screen.findByRole("combobox", { name: "Filter by status" });
    expect(filter).toHaveTextContent("Pending Review");
  });

  it("shows a spinner and loading label on the clicked decision button while the server call is in flight", async () => {
    vi.mocked(youthRepublicFunctions.listApplications).mockResolvedValue({
      applications: [{
        id: "app-1", volunteerId: "vol-1", volunteerName: "Aisha Khan", opportunityId: "opp-1",
        opportunityName: "Beach Cleanup", status: "submitted", appliedAt: "2026-01-01T00:00:00Z",
        applicantName: "Aisha Khan", applicantEmail: "aisha@example.com", applicantPhone: "0300-1234567",
        volunteerStatus: "active", idDocType: "cnic",
        answers: {}, formSnapshot: null, attachmentIdsByField: {},
      }],
      total: 1,
    });
    let resolveDecide: (v: { applicationId: string; participationId: string | null }) => void = () => {};
    vi.mocked(youthRepublicFunctions.decideApplication).mockImplementation(
      () => new Promise((res) => { resolveDecide = res; }),
    );
    const user = userEvent.setup();

    renderWithSwr(<YouthRepublicApplicationsPage />);

    expect(await screen.findByText("Aisha Khan")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Select" }));

    const busyButton = await screen.findByRole("button", { name: /Selecting/ });
    expect(busyButton).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "Waitlist" })).toBeDisabled();

    resolveDecide({ applicationId: "app-1", participationId: "p-1" });
    await waitFor(() => {
      expect(youthRepublicFunctions.decideApplication).toHaveBeenCalled();
    });
  });

  it("renders AccessDeniedGate when user lacks application viewing permissions", () => {
    vi.mocked(useStaffPermissions).mockReturnValue({ ...allPerms, canViewApplications: false });
    renderWithSwr(<YouthRepublicApplicationsPage />);

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Access Denied/i })).toBeInTheDocument();
    expect(screen.getByText(/Applications/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to Dashboard" })).toHaveAttribute("href", "/youth-republic/dashboard");
  });

  describe("action button permissions gating", () => {
    it("hides decision buttons and renders Read-only badge when user lacks canTriageApplications", async () => {
      vi.mocked(useStaffPermissions).mockReturnValue({
        ...allPerms,
        canTriageApplications: false,
      });
      renderWithSwr(<YouthRepublicApplicationsPage />);

      expect(await screen.findByText("Aisha Khan")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Select" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Waitlist" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();
      expect(screen.getByText("Read-only")).toBeInTheDocument();
      // Review Answers button should still be available to view answers
      expect(screen.getByRole("button", { name: "Review Answers" })).toBeInTheDocument();
    });

    it("hides Reconsider button on decided application when user lacks canTriageApplications", async () => {
      vi.mocked(youthRepublicFunctions.listApplications).mockResolvedValue({
        applications: [{
          id: "app-2",
          volunteerId: "vol-2",
          volunteerName: "Bilal Ahmed",
          opportunityId: "opp-1",
          opportunityName: "Beach Cleanup",
          status: "waitlisted",
          appliedAt: "2026-01-01T00:00:00Z",
          applicantName: "Bilal Ahmed",
          applicantEmail: "bilal@example.com",
          applicantPhone: "0300-7654321",
          answers: {},
          formSnapshot: null,
          attachmentIdsByField: {},
        }],
        total: 1,
      });
      vi.mocked(useStaffPermissions).mockReturnValue({
        ...allPerms,
        canTriageApplications: false,
      });
      const user = userEvent.setup();
      renderWithSwr(<YouthRepublicApplicationsPage />);

      await user.click(await screen.findByRole("combobox", { name: "Filter by status" }));
      await user.click(await screen.findByRole("option", { name: "All Application Statuses" }));

      expect(await screen.findByText("Bilal Ahmed")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Reconsider" })).not.toBeInTheDocument();
      expect(screen.getByText("Read-only")).toBeInTheDocument();
    });

    it("hides decision buttons in ApplicationReviewDrawer when user lacks canTriageApplications", async () => {
      vi.mocked(useStaffPermissions).mockReturnValue({
        ...allPerms,
        canTriageApplications: false,
      });
      const user = userEvent.setup();
      renderWithSwr(<YouthRepublicApplicationsPage />);

      expect(await screen.findByText("Aisha Khan")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Review Answers" }));

      // Review drawer opens
      expect(await screen.findByRole("dialog")).toBeInTheDocument();
      expect(screen.getByText("Candidate Application Review")).toBeInTheDocument();
      // Decision buttons should not be in the drawer
      expect(screen.queryByRole("button", { name: "Select" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Waitlist" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();
      // Close button should be present
      expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
      expect(screen.getByText("CNIC Not Verified")).toBeInTheDocument();
      expect(screen.queryByText("CNIC Verified")).not.toBeInTheDocument();
    });

    it("shows CNIC Verified only when the volunteer's identity status is active", async () => {
      vi.mocked(youthRepublicFunctions.listApplications).mockResolvedValue({
        applications: [{
          id: "app-1", volunteerId: "vol-1", volunteerName: "Aisha Khan", opportunityId: "opp-1",
          opportunityName: "Beach Cleanup", status: "submitted", appliedAt: "2026-01-01T00:00:00Z",
          applicantName: "Aisha Khan", applicantEmail: "aisha@example.com", applicantPhone: "0300-1234567",
          volunteerStatus: "active", idDocType: "cnic",
          answers: {}, formSnapshot: null, attachmentIdsByField: {},
        }],
        total: 1,
      });
      const user = userEvent.setup();
      renderWithSwr(<YouthRepublicApplicationsPage />);
      expect(await screen.findByText("Aisha Khan")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Review Answers" }));
      expect(await screen.findByText("CNIC Verified")).toBeInTheDocument();
    });

    it("shows CNIC Rejected when the volunteer's identity status is rejected", async () => {
      vi.mocked(youthRepublicFunctions.listApplications).mockResolvedValue({
        applications: [{
          id: "app-1", volunteerId: "vol-1", volunteerName: "Aisha Khan", opportunityId: "opp-1",
          opportunityName: "Beach Cleanup", status: "submitted", appliedAt: "2026-01-01T00:00:00Z",
          applicantName: "Aisha Khan", applicantEmail: "aisha@example.com", applicantPhone: "0300-1234567",
          volunteerStatus: "rejected", idDocType: "cnic",
          answers: {}, formSnapshot: null, attachmentIdsByField: {},
        }],
        total: 1,
      });
      const user = userEvent.setup();
      renderWithSwr(<YouthRepublicApplicationsPage />);
      expect(await screen.findByText("Aisha Khan")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Review Answers" }));
      expect(await screen.findByText("CNIC Rejected")).toBeInTheDocument();
      expect(screen.queryByText("CNIC Not Verified")).not.toBeInTheDocument();
    });

    it("renders volunteerCode and filters applications by volunteerCode search", async () => {
      vi.mocked(youthRepublicFunctions.listApplications).mockResolvedValue({
        applications: [
          {
            id: "app-1",
            volunteerId: "vol-1",
            volunteerCode: "YR-2026-000053",
            volunteerName: "Sohaib Bin Mohsin",
            opportunityId: "opp-1",
            opportunityName: "Tree Plantation",
            status: "pending_review",
            appliedAt: "2026-01-01T00:00:00Z",
            applicantName: "Sohaib Bin Mohsin",
            applicantEmail: "sohaib@example.com",
            applicantPhone: "0300-1111111",
            answers: {},
            formSnapshot: null,
            attachmentIdsByField: {},
          },
          {
            id: "app-2",
            volunteerId: "vol-2",
            volunteerCode: "YR-2026-000099",
            volunteerName: "Sohaib Bin Mohsin",
            opportunityId: "opp-1",
            opportunityName: "Tree Plantation",
            status: "pending_review",
            appliedAt: "2026-01-01T00:00:00Z",
            applicantName: "Sohaib Bin Mohsin",
            applicantEmail: "other@example.com",
            applicantPhone: "0300-2222222",
            answers: {},
            formSnapshot: null,
            attachmentIdsByField: {},
          },
        ],
        total: 2,
      });

      const user = userEvent.setup();
      renderWithSwr(<YouthRepublicApplicationsPage />);

      expect(await screen.findByText("YR-2026-000053")).toBeInTheDocument();
      expect(screen.getByText("YR-2026-000099")).toBeInTheDocument();

      const searchInput = screen.getByPlaceholderText(/Search candidate name, ID or drive/i);
      await user.type(searchInput, "000053");

      expect(screen.getByText("YR-2026-000053")).toBeInTheDocument();
      expect(screen.queryByText("YR-2026-000099")).not.toBeInTheDocument();
    });
  });

  describe("answer filters", () => {
    const beachApplications = [
      application({
        id: "app-aisha",
        volunteerId: "vol-1",
        opportunityId: "opp-1",
        opportunityName: "Beach Cleanup",
        applicantName: "Aisha Khan",
        answers: { shift: "morning", days: ["sat", "sun"], why: "To help", role: "lead", consent: true },
      }),
      application({
        id: "app-bilal",
        volunteerId: "vol-2",
        opportunityId: "opp-1",
        opportunityName: "Beach Cleanup",
        applicantName: "Bilal Ahmed",
        answers: { shift: "evening", days: ["sat"] },
      }),
      application({
        id: "app-hina",
        volunteerId: "vol-3",
        opportunityId: "opp-1",
        opportunityName: "Beach Cleanup",
        applicantName: "Hina Noor",
        answers: { shift: "morning", days: ["fri"] },
      }),
      application({
        id: "app-cara",
        volunteerId: "vol-4",
        opportunityId: "opp-2",
        opportunityName: "Tree Planting",
        applicantName: "Cara Iqbal",
        answers: { shift: "evening", days: ["fri"] },
      }),
    ];

    async function chooseDrive(user: ReturnType<typeof userEvent.setup>, name: string) {
      await user.click(screen.getByRole("combobox", { name: "Filter by drive" }));
      await user.click(await screen.findByRole("option", { name }));
    }

    it("filters the selected drive by single-choice and multiple-choice answers, then clears on drive change", async () => {
      vi.mocked(youthRepublicFunctions.listApplications).mockResolvedValue({
        applications: beachApplications,
        total: beachApplications.length,
      });
      vi.mocked(youthRepublicFunctions.getOpportunityDetail).mockImplementation(async ({ opportunityId }) => ({
        id: opportunityId,
        name: opportunityId === "opp-2" ? "Tree Planting" : "Beach Cleanup",
        applicationForm: beachForm,
      }) as never);
      const user = userEvent.setup();
      renderWithSwr(<YouthRepublicApplicationsPage />);

      expect(await screen.findByText("Aisha Khan")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Filter by answers" })).not.toBeInTheDocument();

      await chooseDrive(user, "Beach Cleanup");
      const openFilters = screen.getByRole("button", { name: "Filter by answers" });
      expect(openFilters).toHaveAttribute("aria-pressed", "false");
      await user.click(openFilters);

      const dialog = await screen.findByRole("dialog", { name: "Filter applications" });
      expect(dialog).toHaveClass("drawer", "open");
      expect(dialog.previousElementSibling).toHaveClass("drawer-backdrop", "open");
      expect(document.querySelector(".modal-scrim")).toBeNull();
      const shift = within(dialog).getByRole("group", { name: "Preferred shift" });
      const days = within(dialog).getByRole("group", { name: "Available days" });
      expect(within(shift).getByRole("radio", { name: "Morning" })).toBeInTheDocument();
      expect(within(shift).getByRole("radio", { name: "Evening" })).toBeInTheDocument();
      expect(within(days).getByRole("checkbox", { name: "Saturday" })).toHaveClass("brand-checkbox");
      expect(within(dialog).queryByText("Why do you want to join?")).not.toBeInTheDocument();
      expect(within(dialog).queryByText("Campus role")).not.toBeInTheDocument();
      expect(within(dialog).queryByText("I agree to the code of conduct")).not.toBeInTheDocument();
      expect(within(dialog).queryByText("Upload your CV")).not.toBeInTheDocument();
      expect(within(dialog).queryByRole("radio", { name: "Lead" })).not.toBeInTheDocument();

      await user.click(within(days).getByRole("checkbox", { name: "Saturday" }));
      await user.click(within(days).getByRole("checkbox", { name: "Sunday" }));
      expect(screen.getByText("Aisha Khan")).toBeInTheDocument();
      expect(screen.getByText("Bilal Ahmed")).toBeInTheDocument();
      expect(screen.queryByText("Hina Noor")).not.toBeInTheDocument();

      await user.click(within(shift).getByRole("radio", { name: "Morning" }));
      expect(screen.getByText("Aisha Khan")).toBeInTheDocument();
      expect(screen.queryByText("Bilal Ahmed")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Filter by answers" })).toHaveAttribute("aria-pressed", "true");

      await user.click(within(dialog).getByRole("button", { name: "Clear filters" }));
      expect(within(shift).getByRole("radio", { name: "Morning" })).not.toBeChecked();
      expect(within(days).getByRole("checkbox", { name: "Saturday" })).not.toBeChecked();
      expect(screen.getByText("Bilal Ahmed")).toBeInTheDocument();
      expect(screen.getByText("Hina Noor")).toBeInTheDocument();

      await user.click(within(shift).getByRole("radio", { name: "Morning" }));
      await user.click(within(days).getByRole("checkbox", { name: "Saturday" }));
      expect(screen.queryByText("Bilal Ahmed")).not.toBeInTheDocument();

      await user.click(within(dialog).getByRole("button", { name: "Close drawer" }));
      expect(screen.queryByRole("dialog", { name: "Filter applications" })).not.toBeInTheDocument();

      await chooseDrive(user, "Tree Planting");
      expect(await screen.findByText("Cara Iqbal")).toBeInTheDocument();
      expect(screen.queryByText("Aisha Khan")).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Filter by answers" }));
      const nextDialog = await screen.findByRole("dialog", { name: "Filter applications" });
      expect(within(nextDialog).getByRole("radio", { name: "Morning" })).not.toBeChecked();
      expect(within(nextDialog).getByRole("checkbox", { name: "Saturday" })).not.toBeChecked();
      expect(screen.getByRole("button", { name: "Filter by answers" })).toHaveAttribute("aria-pressed", "false");
    });

    it("says when the selected drive has no choice questions", async () => {
      vi.mocked(youthRepublicFunctions.listApplications).mockResolvedValue({
        applications: [
          application({
            id: "app-quiet",
            volunteerId: "vol-9",
            opportunityId: "opp-quiet",
            opportunityName: "Quiet Drive",
            applicantName: "Quiet Applicant",
          }),
        ],
        total: 1,
      });
      vi.mocked(youthRepublicFunctions.getOpportunityDetail).mockResolvedValue({
        id: "opp-quiet",
        name: "Quiet Drive",
        applicationForm: {
          version: 1,
          fields: [
            { id: "why", type: "short_text", label: "Why do you want to join?" },
            { id: "consent", type: "checkbox", label: "I agree to the code of conduct", required: true },
          ],
        },
      } as never);
      const user = userEvent.setup();
      renderWithSwr(<YouthRepublicApplicationsPage />);

      expect(await screen.findByText("Quiet Applicant")).toBeInTheDocument();
      await chooseDrive(user, "Quiet Drive");
      await user.click(screen.getByRole("button", { name: "Filter by answers" }));

      const dialog = await screen.findByRole("dialog", { name: "Filter applications" });
      expect(within(dialog).getByText("This drive has no single-choice or multiple-choice questions.")).toBeInTheDocument();
      expect(within(dialog).queryByRole("radio")).not.toBeInTheDocument();
      expect(within(dialog).queryByRole("checkbox")).not.toBeInTheDocument();
    });

    it("shows a load error inside the same drawer", async () => {
      vi.mocked(youthRepublicFunctions.getOpportunityDetail).mockRejectedValue(new Error("forbidden"));
      const user = userEvent.setup();
      renderWithSwr(<YouthRepublicApplicationsPage />);

      expect(await screen.findByText("Aisha Khan")).toBeInTheDocument();
      await chooseDrive(user, "Beach Cleanup");
      await user.click(screen.getByRole("button", { name: "Filter by answers" }));

      expect(await screen.findByText("Could not load this drive's form.")).toBeInTheDocument();
      expect(screen.getByRole("dialog", { name: "Filter applications" })).toHaveClass("drawer", "open");
    });
  });

  it("paginates through applications with Next and Previous controls and resets offset on filter change", async () => {
    vi.mocked(youthRepublicFunctions.listApplications).mockImplementation(async (payload) => {
      const offset = payload.offset ?? 0;
      if (offset === 0) {
        return {
          applications: Array.from({ length: 25 }, (_, i) =>
            application({
              id: `app-${i + 1}`,
              volunteerId: `vol-${i + 1}`,
              opportunityId: "opp-1",
              opportunityName: "Beach Cleanup",
              applicantName: `Candidate ${i + 1}`,
            }),
          ),
          total: 30,
        };
      }
      return {
        applications: Array.from({ length: 5 }, (_, i) =>
          application({
            id: `app-${26 + i}`,
            volunteerId: `vol-${26 + i}`,
            opportunityId: "opp-1",
            opportunityName: "Beach Cleanup",
            applicantName: `Candidate ${26 + i}`,
          }),
        ),
        total: 30,
      };
    });

    const user = userEvent.setup();
    renderWithSwr(<YouthRepublicApplicationsPage />);

    expect(await screen.findByText("Candidate 1")).toBeInTheDocument();
    expect(screen.getByText("Showing 1–25 of 30")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(await screen.findByText("Candidate 26")).toBeInTheDocument();
    expect(screen.getByText("Showing 26–30 of 30")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Previous" })).toBeEnabled();

    // Changing status filter resets back to page 1 (offset 0)
    await user.click(screen.getByRole("combobox", { name: "Filter by status" }));
    await user.click(screen.getByRole("option", { name: "Selected" }));

    await waitFor(() => {
      expect(youthRepublicFunctions.listApplications).toHaveBeenLastCalledWith(
        expect.objectContaining({ offset: 0, limit: 25, status: "selected" }),
        "staff-jwt",
      );
    });
  });

  it("accumulates matching rows across pages when answer filters are active and updates the count", async () => {
    const allApps = Array.from({ length: 30 }, (_, i) =>
      application({
        id: `app-${i + 1}`,
        volunteerId: `vol-${i + 1}`,
        opportunityId: "opp-1",
        opportunityName: "Beach Cleanup",
        applicantName: `Candidate ${i + 1}`,
        answers: {
          q_car: i === 0 || i === 1 || i === 27 ? "yes" : "no",
        },
      }),
    );

    vi.mocked(youthRepublicFunctions.listApplications).mockImplementation(async (payload) => {
      const offset = payload.offset ?? 0;
      const limit = payload.limit ?? 25;
      return {
        applications: allApps.slice(offset, offset + limit),
        total: allApps.length,
      };
    });

    vi.mocked(youthRepublicFunctions.getOpportunityDetail).mockResolvedValue({
      id: "opp-1",
      organizationId: "org-1",
      name: "Beach Cleanup",
      type: "environment",
      isOnline: false,
      duties: [],
      eligibility: [],
      whatToBring: [],
      computedStatus: "open",
      applicationForm: {
        version: 1,
        fields: [
          {
            id: "q_car",
            type: "radio",
            label: "Has transport?",
            required: true,
            options: [
              { value: "yes", label: "Yes" },
              { value: "no", label: "No" },
            ],
          },
        ],
      },
    });

    const user = userEvent.setup();
    renderWithSwr(<YouthRepublicApplicationsPage />);

    await screen.findByText("Candidate 1");
    await user.click(screen.getByRole("combobox", { name: "Filter by drive" }));
    await user.click(await screen.findByRole("option", { name: "Beach Cleanup" }));

    await user.click(screen.getByRole("button", { name: "Filter by answers" }));
    const dialog = await screen.findByRole("dialog", { name: "Filter applications" });
    await user.click(await within(dialog).findByRole("radio", { name: "Yes" }));

    await waitFor(() => {
      expect(screen.getByText("Candidate 1")).toBeInTheDocument();
      expect(screen.getByText("Candidate 2")).toBeInTheDocument();
      expect(screen.getByText("Candidate 28")).toBeInTheDocument();
    });
    expect(screen.queryByText("Candidate 3")).not.toBeInTheDocument();
    expect(screen.getByText("Showing 1–3 of 3")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next" })).not.toBeInTheDocument();
  });
});

