import { screen, waitFor } from "@testing-library/react";
import { renderWithSwr } from "@/tests/renderWithSwr";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import YouthRepublicVolunteersPage from "./page";
import { getBrowserSupabaseClient } from "@/lib/supabase/browserClient";
import { fetchStaffToken } from "@/lib/staffToken";
import * as youthRepublicFunctions from "@/lib/youthRepublicFunctions";
import * as shell from "@/components/shell/AppShell";
import { useStaffPermissions, type StaffPermissions } from "@/components/shell/useStaffPermissions";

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

describe("YouthRepublicVolunteersPage", () => {
  beforeEach(() => {
    vi.mocked(shell.useSelectedOrg).mockReturnValue("org-1");
    vi.mocked(shell.useShellStaffToken).mockReturnValue("staff-jwt");
    vi.mocked(useStaffPermissions).mockReturnValue(allPerms);
    vi.mocked(getBrowserSupabaseClient).mockReturnValue({
      auth: { getSession: vi.fn().mockResolvedValue({ data: { session: { access_token: "platform-token" } } }) },
    } as never);
    vi.mocked(fetchStaffToken).mockResolvedValue("staff-jwt");
    vi.mocked(youthRepublicFunctions.listVolunteers).mockReset();
  });

  it("lists volunteers and re-fetches (debounced) as the search term is typed", async () => {
    vi.mocked(youthRepublicFunctions.listVolunteers).mockResolvedValue({
      volunteers: [{
        id: "vol-1", volunteerCode: "YR-2026-00001", fullName: "Aisha Khan", email: "aisha@example.com",
        phone: "0300-1111111", city: "Lahore", province: "Punjab", institution: "LUMS", status: "active",
      }],
      total: 1,
    });
    const user = userEvent.setup();

    renderWithSwr(<YouthRepublicVolunteersPage />);

    expect(await screen.findByText("Aisha Khan")).toBeInTheDocument();

    expect(screen.queryByRole("button", { name: "Search" })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("Search"), "Aisha");

    await waitFor(() => {
      expect(youthRepublicFunctions.listVolunteers).toHaveBeenLastCalledWith(
        expect.objectContaining({ organizationId: "org-1", search: "Aisha" }),
        "staff-jwt",
      );
    });
  });

  it("links each row to its volunteer detail page", async () => {
    vi.mocked(youthRepublicFunctions.listVolunteers).mockResolvedValue({
      volunteers: [{
        id: "vol-1", volunteerCode: "YR-2026-00001", fullName: "Aisha Khan", email: "aisha@example.com",
        phone: "0300-1111111", city: "Lahore", province: "Punjab", institution: "LUMS", status: "active",
      }],
      total: 1,
    });

    renderWithSwr(<YouthRepublicVolunteersPage />);

    const link = await screen.findByRole("link", { name: "Aisha Khan" });
    expect(link).toHaveAttribute("href", "/youth-republic/volunteers/vol-1");
  });

  it("labels a rejected volunteer without treating them as active", async () => {
    vi.mocked(youthRepublicFunctions.listVolunteers).mockResolvedValue({
      volunteers: [{
        id: "vol-1", volunteerCode: "YR-2026-00001", fullName: "Aisha Khan", email: "aisha@example.com",
        phone: "0300-1111111", city: "Lahore", province: "Punjab", institution: "LUMS", status: "rejected",
      }],
      total: 1,
    });

    renderWithSwr(<YouthRepublicVolunteersPage />);

    expect(await screen.findByText("Rejected")).toBeInTheDocument();
    expect(screen.queryByText("pending_verification")).not.toBeInTheDocument();
  });

  it("renders AccessDeniedGate when user lacks volunteer viewing permissions", () => {
    vi.mocked(useStaffPermissions).mockReturnValue({ ...allPerms, canViewVolunteers: false });
    renderWithSwr(<YouthRepublicVolunteersPage />);

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Access Denied/i })).toBeInTheDocument();
    expect(screen.getByText(/Volunteers/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to Dashboard" })).toHaveAttribute("href", "/youth-republic/dashboard");
  });

  it("paginates through volunteers with Next and Previous controls", async () => {
    const makeVolunteer = (i: number) => ({
      id: `vol-${i}`,
      volunteerCode: `YR-2026-${String(i).padStart(5, "0")}`,
      fullName: `Volunteer ${i}`,
      email: `v${i}@example.com`,
      phone: `0300-00000${String(i).padStart(2, "0")}`,
      city: "Lahore",
      province: "Punjab",
      institution: "LUMS",
      status: "active" as const,
    });
    const page1 = Array.from({ length: 25 }, (_, i) => makeVolunteer(i + 1));
    const page2 = Array.from({ length: 5 }, (_, i) => makeVolunteer(i + 26));

    vi.mocked(youthRepublicFunctions.listVolunteers).mockImplementation(async (payload) => {
      if ((payload.offset ?? 0) === 25) {
        return { volunteers: page2, total: 30 };
      }
      return { volunteers: page1, total: 30 };
    });

    const user = userEvent.setup();
    renderWithSwr(<YouthRepublicVolunteersPage />);

    expect(await screen.findByText("Volunteer 1")).toBeInTheDocument();
    expect(screen.getByText("Showing 1–25 of 30")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(await screen.findByText("Volunteer 26")).toBeInTheDocument();
    expect(screen.getByText("Showing 26–30 of 30")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Previous" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Previous" }));
    expect(await screen.findByText("Volunteer 1")).toBeInTheDocument();
  });
});
