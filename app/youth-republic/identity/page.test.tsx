import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithSwr } from "@/tests/renderWithSwr";
import * as youthRepublicFunctions from "@/lib/youthRepublicFunctions";
import * as shell from "@/components/shell/AppShell";
import { useStaffPermissions, type StaffPermissions } from "@/components/shell/useStaffPermissions";
import { ToastProvider } from "@/components/shell/ToastContext";
import IdentityVerificationPage from "./page";
import type { PendingVolunteer } from "@/lib/youthRepublicFunctions";

vi.mock("@/lib/youthRepublicFunctions");
vi.mock("@/components/shell/useStaffPermissions", () => ({
  useStaffPermissions: vi.fn(),
}));
vi.mock("@/components/shell/AppShell", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/shell/AppShell")>();
  return { ...actual, useShellStaffToken: vi.fn(), useSelectedOrg: vi.fn() };
});

const SIGNED = "https://files.example/volunteer/vol-1/att-1.jpg?X-Amz-Signature=super-secret";
const DOCUMENT_NUMBER = "35202-1234567-1";

const volunteer: PendingVolunteer = {
  id: "vol-1",
  volunteerCode: "YR-2026-000001",
  fullName: "Aisha Khan",
  dob: "2001-05-01",
  idDocType: "cnic",
  idDocNumber: DOCUMENT_NUMBER,
  city: "Lahore",
  institution: "LUMS",
  submittedAt: "2026-08-01T00:00:00.000Z",
  idDocAttachmentId: "att-1",
};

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
  canVerifyIdentity: true,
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

function jpegResponse() {
  return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), {
    status: 200,
    headers: { "content-type": "image/jpeg" },
  });
}

describe("IdentityVerificationPage", () => {
  beforeEach(() => {
    vi.mocked(shell.useShellStaffToken).mockReturnValue("staff-jwt");
    vi.mocked(shell.useSelectedOrg).mockReturnValue("org-1");
    vi.mocked(useStaffPermissions).mockReturnValue(allPerms);
    vi.mocked(youthRepublicFunctions.listPendingVolunteers).mockResolvedValue({
      volunteers: [volunteer],
      total: 1,
    });
    vi.mocked(youthRepublicFunctions.getAttachment).mockResolvedValue({ url: SIGNED });
    vi.mocked(youthRepublicFunctions.verifyVolunteer).mockReset();
    vi.mocked(youthRepublicFunctions.lookupVolunteerForVerification).mockReset();
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      writable: true,
      value: vi.fn(() => "blob:identity-preview"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      writable: true,
      value: vi.fn(),
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async () => jpegResponse()));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    URL.revokeObjectURL = () => {};
  });

  it("lists pending volunteers without showing document numbers until review", async () => {
    renderWithSwr(<IdentityVerificationPage />);

    expect(await screen.findByText("Aisha Khan")).toBeInTheDocument();
    expect(screen.getByText("YR-2026-000001")).toBeInTheDocument();
    expect(screen.getByText("CNIC")).toBeInTheDocument();
    expect(screen.getByText("On file")).toBeInTheDocument();
    expect(screen.getByText("1 Aug 2026")).toBeInTheDocument();
    expect(screen.getByText(/marks them rejected/i)).toBeInTheDocument();
    expect(screen.getByText(/return to this queue after/i)).toBeInTheDocument();
    expect(screen.queryByText(DOCUMENT_NUMBER)).not.toBeInTheDocument();
    expect(screen.queryByText("Rejected")).not.toBeInTheDocument();
    expect(youthRepublicFunctions.listPendingVolunteers).toHaveBeenCalledWith(
      { limit: 25, offset: 0, search: undefined },
      "staff-jwt",
    );
  });

  it("opens the document through a signed URL that is not stored, then approves", async () => {
    vi.mocked(youthRepublicFunctions.verifyVolunteer).mockResolvedValue({ status: "active" });
    const user = userEvent.setup();
    renderWithSwr(<IdentityVerificationPage />);

    await user.click(await screen.findByRole("button", { name: "Review" }));
    expect(youthRepublicFunctions.getAttachment).toHaveBeenCalledWith({ attachmentId: "att-1" }, "staff-jwt");

    const image = await screen.findByRole("img", { name: "Submitted identity document" });
    expect(image).toHaveAttribute("src", "blob:identity-preview");
    expect(document.body.innerHTML).not.toContain("super-secret");
    expect(screen.getByText(DOCUMENT_NUMBER)).toBeInTheDocument();
    expect(localStorage.setItem).not.toHaveBeenCalled();
    expect(sessionStorage.setItem).not.toHaveBeenCalled();

    expect(screen.getByRole("button", { name: "Approve" })).toBeDisabled();
    fireEvent.load(image);
    await waitFor(() => expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Approve" }));
    await user.click(screen.getByRole("button", { name: "Confirm approval" }));

    await waitFor(() => {
      expect(youthRepublicFunctions.verifyVolunteer).toHaveBeenCalledWith(
        { volunteerId: "vol-1", decision: "verify" },
        "staff-jwt",
      );
    });
    const payload = vi.mocked(youthRepublicFunctions.verifyVolunteer).mock.calls[0][0];
    expect(payload).not.toHaveProperty("reason");
    expect(payload).not.toHaveProperty("status");
    expect(JSON.stringify(payload)).not.toContain(DOCUMENT_NUMBER);
  });

  it("requires a reason to reject, then drops the volunteer from the pending queue", async () => {
    let rejected = false;
    vi.mocked(youthRepublicFunctions.listPendingVolunteers).mockImplementation(async () => ({
      volunteers: rejected ? [] : [volunteer],
      total: rejected ? 0 : 1,
    }));
    vi.mocked(youthRepublicFunctions.verifyVolunteer).mockImplementation(async () => {
      rejected = true;
      return { status: "rejected", identityDocumentRemoved: true };
    });
    const user = userEvent.setup();
    renderWithSwr(
      <ToastProvider>
        <IdentityVerificationPage />
      </ToastProvider>,
    );

    await user.click(await screen.findByRole("button", { name: "Review" }));
    const reject = await screen.findByRole("button", { name: "Reject" });
    expect(reject).toBeDisabled();

    await user.type(screen.getByLabelText("Reason for rejection"), DOCUMENT_NUMBER);
    await user.click(screen.getByRole("button", { name: "Reject" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/document number/i);
    expect(youthRepublicFunctions.verifyVolunteer).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText("Reason for rejection"));
    await user.type(screen.getByLabelText("Reason for rejection"), "Photo is blurry");
    await user.click(screen.getByRole("button", { name: "Reject" }));

    await waitFor(() => {
      expect(youthRepublicFunctions.verifyVolunteer).toHaveBeenCalledWith(
        { volunteerId: "vol-1", decision: "reject", reason: "Photo is blurry" },
        "staff-jwt",
      );
    });
    const payload = vi.mocked(youthRepublicFunctions.verifyVolunteer).mock.calls[0][0];
    expect(payload).not.toHaveProperty("status");
    expect(JSON.stringify(payload)).not.toContain(DOCUMENT_NUMBER);

    const toast = await screen.findByText(/Aisha Khan was marked rejected/i);
    expect(toast).toHaveTextContent(/shown the reason/);
    expect(toast).toHaveTextContent(/return to this queue after uploading a new document/);
    expect(toast).not.toHaveTextContent(/document was removed|was removed/i);
    expect(await screen.findByText(/No volunteers are waiting/i)).toBeInTheDocument();
    expect(screen.queryByText("YR-2026-000001")).not.toBeInTheDocument();
    expect(screen.queryByText("pending_verification")).not.toBeInTheDocument();
    expect(youthRepublicFunctions.listPendingVolunteers).toHaveBeenLastCalledWith(
      { limit: 25, offset: 0, search: undefined },
      "staff-jwt",
    );
  });

  it("keeps reject available when the document could not be deleted", async () => {
    vi.mocked(youthRepublicFunctions.verifyVolunteer).mockResolvedValue({
      status: "rejected",
      identityDocumentRemoved: false,
    });
    const user = userEvent.setup();
    renderWithSwr(
      <ToastProvider>
        <IdentityVerificationPage />
      </ToastProvider>,
    );

    await user.click(await screen.findByRole("button", { name: "Review" }));
    await user.type(screen.getByLabelText("Reason for rejection"), "Photo is blurry");
    await user.click(screen.getByRole("button", { name: "Reject" }));

    const notices = await screen.findAllByText(/could not be deleted/i);
    expect(notices.length).toBeGreaterThan(0);
    for (const notice of notices) {
      expect(notice).toHaveTextContent(/Reject again/i);
      expect(notice).not.toHaveTextContent(/document was removed|was removed/i);
    }
    expect(screen.getByRole("button", { name: "Reject" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Reject" }));
    await waitFor(() => expect(youthRepublicFunctions.verifyVolunteer).toHaveBeenCalledTimes(2));
    expect(youthRepublicFunctions.verifyVolunteer).toHaveBeenLastCalledWith(
      { volunteerId: "vol-1", decision: "reject", reason: "Photo is blurry" },
      "staff-jwt",
    );
  });

  it("hides awaiting-document volunteers from the queue and never fetches an attachment for them", async () => {
    vi.mocked(youthRepublicFunctions.listPendingVolunteers).mockResolvedValue({
      volunteers: [{ ...volunteer, idDocAttachmentId: null }],
      total: 1,
    });
    renderWithSwr(<IdentityVerificationPage />);

    expect(
      await screen.findByText("No volunteers are waiting for identity verification."),
    ).toBeInTheDocument();
    expect(screen.queryByText("Awaiting document")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Review" })).not.toBeInTheDocument();
    expect(youthRepublicFunctions.getAttachment).not.toHaveBeenCalled();
  });

  it("drops a signed URL that arrives after the review is closed", async () => {
    let resolveAttachment: (value: { url: string }) => void = () => {};
    vi.mocked(youthRepublicFunctions.getAttachment).mockImplementation(
      () => new Promise((resolve) => {
        resolveAttachment = resolve;
      }),
    );
    const user = userEvent.setup();
    renderWithSwr(<IdentityVerificationPage />);

    await user.click(await screen.findByRole("button", { name: "Review" }));
    await user.click(screen.getByRole("button", { name: "Close" }));
    resolveAttachment({ url: SIGNED });
    await waitFor(() => expect(youthRepublicFunctions.getAttachment).toHaveBeenCalled());
    expect(document.body.innerHTML).not.toContain("super-secret");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("searches and pages the queue", async () => {
    vi.mocked(youthRepublicFunctions.listPendingVolunteers).mockResolvedValue({
      volunteers: [volunteer],
      total: 30,
    });
    const user = userEvent.setup();
    renderWithSwr(<IdentityVerificationPage />);

    expect(await screen.findByText("Showing 1–1 of 30")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => {
      expect(youthRepublicFunctions.listPendingVolunteers).toHaveBeenLastCalledWith(
        { limit: 25, offset: 25, search: undefined },
        "staff-jwt",
      );
    });

    await user.type(screen.getByLabelText("Search"), "Aisha");
    await waitFor(() => {
      expect(youthRepublicFunctions.listPendingVolunteers).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: "Aisha", offset: 0 }),
        "staff-jwt",
      );
    });
  });

  it("hides the queue from staff without can_verify_identity or physical permission", () => {
    vi.mocked(useStaffPermissions).mockReturnValue({
      ...allPerms,
      canVerifyIdentity: false,
      canVerifyIdentityPhysical: false,
    });
    renderWithSwr(<IdentityVerificationPage />);

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Access Denied/i })).toBeInTheDocument();
    expect(screen.getByText(/Identity Verification/i)).toBeInTheDocument();
    expect(screen.queryByText("Aisha Khan")).not.toBeInTheDocument();
    expect(youthRepublicFunctions.listPendingVolunteers).not.toHaveBeenCalled();
    expect(youthRepublicFunctions.getAttachment).not.toHaveBeenCalled();
    expect(youthRepublicFunctions.verifyVolunteer).not.toHaveBeenCalled();
  });

  it("shows only exact lookup and physical approval for leads with canVerifyIdentityPhysical", async () => {
    vi.mocked(useStaffPermissions).mockReturnValue({
      ...allPerms,
      canVerifyIdentity: false,
      canVerifyIdentityPhysical: true,
    });
    vi.mocked(youthRepublicFunctions.lookupVolunteerForVerification).mockResolvedValue({
      volunteer: {
        id: "vol-1",
        volunteerCode: "YR-2026-000001",
        fullName: "Aisha Khan",
        dob: "2001-05-01",
        idDocType: "cnic",
        idDocNumber: DOCUMENT_NUMBER,
        city: "Lahore",
        institution: "LUMS",
        status: "pending_verification",
        physicalVerificationRequested: true,
      },
    });
    vi.mocked(youthRepublicFunctions.verifyVolunteer).mockResolvedValue({
      status: "active",
      identityDocumentRemoved: true,
    });

    const user = userEvent.setup();
    renderWithSwr(
      <ToastProvider>
        <IdentityVerificationPage />
      </ToastProvider>,
    );

    expect(screen.getByRole("heading", { name: "Identity Verification" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Document Queue" })).not.toBeInTheDocument();
    expect(youthRepublicFunctions.listPendingVolunteers).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText("Volunteer ID or email"), "YR-2026-000001");
    await user.click(screen.getByRole("button", { name: "Search" }));

    expect(youthRepublicFunctions.lookupVolunteerForVerification).toHaveBeenCalledWith(
      { organizationId: "org-1", query: "YR-2026-000001" },
      "staff-jwt",
    );
    expect(await screen.findByText("Aisha Khan")).toBeInTheDocument();
    expect(screen.getByText(DOCUMENT_NUMBER)).toBeInTheDocument();
    expect(screen.getByText("In-person requested")).toBeInTheDocument();
    expect(screen.getByText("Pending verification")).toBeInTheDocument();

    const approveBtn = screen.getByRole("button", { name: "Approve verification" });
    expect(approveBtn).toBeDisabled();

    await user.click(
      screen.getByLabelText(/physically inspected this volunteer.*original government ID/i),
    );
    expect(approveBtn).toBeEnabled();

    await user.click(approveBtn);
    await waitFor(() => {
      expect(youthRepublicFunctions.verifyVolunteer).toHaveBeenCalledWith(
        {
          volunteerId: "vol-1",
          decision: "verify",
          method: "physical",
          organizationId: "org-1",
        },
        "staff-jwt",
      );
    });
    expect(await screen.findByText("This volunteer is already verified.")).toBeInTheDocument();
    expect(youthRepublicFunctions.getAttachment).not.toHaveBeenCalled();
  });

  it("shows empty message when exact physical lookup finds no match", async () => {
    vi.mocked(useStaffPermissions).mockReturnValue({
      ...allPerms,
      canVerifyIdentity: false,
      canVerifyIdentityPhysical: true,
    });
    vi.mocked(youthRepublicFunctions.lookupVolunteerForVerification).mockResolvedValue({
      volunteer: null,
    });

    const user = userEvent.setup();
    renderWithSwr(<IdentityVerificationPage />);

    await user.type(screen.getByLabelText("Volunteer ID or email"), "YR-9999-000000");
    await user.click(screen.getByRole("button", { name: "Search" }));

    expect(
      await screen.findByText("No volunteer found matching that exact Volunteer ID or email."),
    ).toBeInTheDocument();
  });

  it("allows central verifiers to switch between Document Queue and Physical Verification tabs", async () => {
    const user = userEvent.setup();
    renderWithSwr(<IdentityVerificationPage />);

    expect(await screen.findByRole("tab", { name: "Document Queue" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await user.click(screen.getByRole("tab", { name: "Physical Verification" }));
    expect(screen.getByLabelText("Volunteer ID or email")).toBeInTheDocument();
  });

  it("excludes volunteers without a document on file from the Document Queue", async () => {
    vi.mocked(youthRepublicFunctions.listPendingVolunteers).mockResolvedValue({
      volunteers: [
        volunteer,
        {
          ...volunteer,
          id: "vol-physical-only",
          fullName: "In Person Applicant",
          volunteerCode: "YR-2026-000099",
          idDocAttachmentId: null,
          physicalVerificationRequested: true,
        },
        {
          ...volunteer,
          id: "vol-awaiting",
          fullName: "Awaiting Doc Applicant",
          volunteerCode: "YR-2026-000098",
          idDocAttachmentId: null,
          physicalVerificationRequested: false,
        },
      ],
      total: 1,
    });
    renderWithSwr(<IdentityVerificationPage />);
    expect(await screen.findByText("Aisha Khan")).toBeInTheDocument();
    expect(screen.queryByText("In Person Applicant")).not.toBeInTheDocument();
    expect(screen.queryByText("Awaiting Doc Applicant")).not.toBeInTheDocument();
  });
});
