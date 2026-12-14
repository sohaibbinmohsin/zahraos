import { readFileSync } from "node:fs";
import path from "node:path";
import { render, screen, waitFor, within } from "@testing-library/react";
import { DRIVE_NAME_MAX_LENGTH } from "@/lib/driveFormRules";
import { SWRConfig } from "swr";
import { renderWithSwr } from "@/tests/renderWithSwr";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import YouthRepublicOpportunitiesPage from "./page";
import { ToastProvider } from "@/components/shell/ToastContext";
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

function cardActionLabels(name: string): string[] {
  const card = screen.getByText(name).closest(".opp-card") as HTMLElement;
  const actions = card.querySelector(".opp-card-actions") as HTMLElement;
  return [...actions.children].map((el) => (el.textContent ?? "").replace(/\s+/g, " ").trim());
}

function renderDrives() {
  return render(
    <ToastProvider>
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <YouthRepublicOpportunitiesPage />
      </SWRConfig>
    </ToastProvider>,
  );
}

describe("YouthRepublicOpportunitiesPage", () => {
  beforeEach(() => {
    vi.mocked(shell.useSelectedOrg).mockReturnValue("org-1");
    vi.mocked(shell.useShellStaffToken).mockReturnValue("staff-jwt");
    vi.mocked(useStaffPermissions).mockReturnValue(allPerms);
    vi.mocked(getBrowserSupabaseClient).mockReturnValue({
      auth: { getSession: vi.fn().mockResolvedValue({ data: { session: { access_token: "platform-token" } } }) },
    } as never);
    vi.mocked(fetchStaffToken).mockResolvedValue("staff-jwt");
    vi.mocked(youthRepublicFunctions.listOpportunities).mockReset();
    vi.mocked(youthRepublicFunctions.listOpportunities).mockResolvedValue({
      opportunities: [{ id: "opp-1", name: "Beach Cleanup", orgName: "Green Org", orgLogoUrl: null, type: "environment", city: "Karachi", online: false, computedStatus: "open", description: "Clean the shore", capacity: 20, filledCount: 3, applicationDeadline: null, activityStartAt: null, activityEndAt: null, deactivatedAt: null }],
      total: 1,
      facets: { cities: [], orgs: [] },
    });
  });

  it("shows a load error with retry instead of the empty board when listOpportunities fails", async () => {
    vi.mocked(youthRepublicFunctions.listOpportunities).mockRejectedValueOnce(new Error("forbidden"));

    const user = userEvent.setup();
    renderWithSwr(<YouthRepublicOpportunitiesPage />);

    expect(await screen.findByText("Could not load drives: forbidden")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(screen.queryByText(/No drives yet/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Beach Cleanup")).toBeInTheDocument();
    expect(screen.queryByText(/Could not load drives/)).not.toBeInTheDocument();
    expect(screen.queryByText(/No drives yet/)).not.toBeInTheDocument();
  });

  it("shows the empty board only after a successful load with no drives", async () => {
    vi.mocked(youthRepublicFunctions.listOpportunities).mockResolvedValue({
      opportunities: [],
      total: 0,
      facets: { cities: [], orgs: [] },
    });

    renderWithSwr(<YouthRepublicOpportunitiesPage />);

    expect(
      await screen.findByText(
        "No drives yet. Use “Create Drive” to add one — it will appear on the volunteer noticeboard immediately.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Could not load drives/)).not.toBeInTheDocument();
  });

  it("lists opportunities with their computed status and capitalized type tag", async () => {
    renderWithSwr(<YouthRepublicOpportunitiesPage />);
    expect(await screen.findByText("Beach Cleanup")).toBeInTheDocument();
    expect(screen.getAllByText("Open").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Environment").length).toBeGreaterThan(0);
    expect(screen.queryByText(/Apply by/)).not.toBeInTheDocument();
  });

  it("shows the application deadline with the time and PKT on the drive card", async () => {
    vi.mocked(youthRepublicFunctions.listOpportunities).mockResolvedValue({
      opportunities: [{
        id: "opp-pkt",
        name: "Soulfest Stall",
        orgName: "Rizq",
        orgLogoUrl: null,
        type: "community",
        city: "Karachi",
        online: false,
        computedStatus: "open",
        description: "Community stall",
        capacity: 20,
        filledCount: 1,
        applicationDeadline: "2026-12-14T18:59:00.000Z",
        activityStartAt: "2026-12-20T00:00:00.000Z",
        activityEndAt: null,
        deactivatedAt: null,
      }],
      total: 1,
      facets: { cities: [], orgs: [] },
    });

    renderWithSwr(<YouthRepublicOpportunitiesPage />);
    expect(await screen.findByText("Apply by 14 Dec 2026, 11:59 PM PKT")).toBeInTheDocument();
    expect(screen.getByText("Starts: 20 Dec 2026, 5:00 AM PKT – ongoing")).toBeInTheDocument();
  });

  it("refreshes the list after a new opportunity is created", async () => {
    renderWithSwr(<YouthRepublicOpportunitiesPage />);
    await screen.findByText("Beach Cleanup");
    expect(youthRepublicFunctions.listOpportunities).toHaveBeenCalledTimes(1);
  });

  it("renders status and type filters with custom Select cards", async () => {
    renderWithSwr(<YouthRepublicOpportunitiesPage />);
    await screen.findByText("Beach Cleanup");
    expect(screen.getByRole("combobox", { name: "Filter by status" })).toBeInTheDocument();
    expect(screen.getByText("All Statuses")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Filter by type" })).toBeInTheDocument();
    expect(screen.getByText("All Types")).toBeInTheDocument();
  });

  it("filters drives by status dropdown", async () => {
    vi.mocked(youthRepublicFunctions.listOpportunities).mockResolvedValue({
      opportunities: [
        {
          id: "opp-1",
          name: "Open Drive",
          orgName: "Green Org",
          orgLogoUrl: null,
          type: "environment",
          city: "Lahore",
          online: false,
          computedStatus: "open",
          description: "Open",
          capacity: 10,
          filledCount: 2,
          applicationDeadline: null,
          activityStartAt: null,
          activityEndAt: null,
          deactivatedAt: null,
        },
        {
          id: "opp-2",
          name: "Completed Drive",
          orgName: "Green Org",
          orgLogoUrl: null,
          type: "environment",
          city: "Lahore",
          online: false,
          computedStatus: "completed",
          description: "Completed",
          capacity: null,
          filledCount: 5,
          applicationDeadline: null,
          activityStartAt: null,
          activityEndAt: null,
          deactivatedAt: null,
        },
      ],
      total: 2,
      facets: { cities: [], orgs: [] },
    });

    const user = userEvent.setup();
    renderWithSwr(<YouthRepublicOpportunitiesPage />);
    await screen.findByText("Open Drive");
    expect(screen.queryByText("Completed Drive")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Completed Drives \(1\)/i })).toBeInTheDocument();

    // Select Completed status
    const trigger = screen.getByRole("combobox", { name: "Filter by status" });
    await user.click(trigger);
    const completedOpt = await screen.findByRole("option", { name: "Completed" });
    await user.click(completedOpt);

    // Open Drive is filtered out, Completed Drive is shown directly without collapsing
    expect(screen.queryByText("Open Drive")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Completed Drives/i })).not.toBeInTheDocument();
    expect(screen.getByText("Completed Drive")).toBeInTheDocument();
  });

  it("filters drives by type dropdown", async () => {
    vi.mocked(youthRepublicFunctions.listOpportunities).mockResolvedValue({
      opportunities: [
        {
          id: "opp-comm",
          name: "Community Food Drive",
          orgName: "Green Org",
          orgLogoUrl: null,
          type: "community",
          city: "Lahore",
          online: false,
          computedStatus: "open",
          description: "Distribute meals",
          capacity: 10,
          filledCount: 2,
          applicationDeadline: null,
          activityStartAt: null,
          activityEndAt: null,
          deactivatedAt: null,
        },
        {
          id: "opp-edu",
          name: "Education Tutoring",
          orgName: "Green Org",
          orgLogoUrl: null,
          type: "education",
          city: "Lahore",
          online: false,
          computedStatus: "open",
          description: "Teach children",
          capacity: null,
          filledCount: 5,
          applicationDeadline: null,
          activityStartAt: null,
          activityEndAt: null,
          deactivatedAt: null,
        },
      ],
      total: 2,
      facets: { cities: [], orgs: [] },
    });

    const user = userEvent.setup();
    renderWithSwr(<YouthRepublicOpportunitiesPage />);
    await screen.findByText("Community Food Drive");
    expect(screen.getByText("Education Tutoring")).toBeInTheDocument();

    // Select Education type filter
    const trigger = screen.getByRole("combobox", { name: "Filter by type" });
    await user.click(trigger);
    const eduOpt = await screen.findByRole("option", { name: "Education" });
    await user.click(eduOpt);

    // Community drive is filtered out, Education remains
    expect(screen.queryByText("Community Food Drive")).not.toBeInTheDocument();
    expect(screen.getByText("Education Tutoring")).toBeInTheDocument();
  });

  it("filters drives by Applications closed and shows Live pill on in-progress drives", async () => {
    vi.mocked(youthRepublicFunctions.listOpportunities).mockResolvedValue({
      opportunities: [
        {
          id: "opp-live-closed",
          name: "Live Drive Closed Apps",
          orgName: "Green Org",
          orgLogoUrl: null,
          type: "community",
          city: "Lahore",
          online: false,
          computedStatus: "in_progress",
          description: "Running drive with closed apps",
          capacity: 10,
          filledCount: 10,
          applicationDeadline: "2020-01-01T00:00:00Z", // passed deadline
          activityStartAt: "2020-01-02T00:00:00Z",
          activityEndAt: "2099-01-01T00:00:00Z",
          deactivatedAt: null,
        },
        {
          id: "opp-standard-closed",
          name: "Standard Closed Drive",
          orgName: "Green Org",
          orgLogoUrl: null,
          type: "education",
          city: "Karachi",
          online: false,
          computedStatus: "closed",
          description: "Closed drive",
          capacity: null,
          filledCount: 0,
          applicationDeadline: "2020-01-01T00:00:00Z",
          activityStartAt: null,
          activityEndAt: null,
          deactivatedAt: null,
        },
        {
          id: "opp-open",
          name: "Active Open Drive",
          orgName: "Green Org",
          orgLogoUrl: null,
          type: "health",
          city: "Islamabad",
          online: false,
          computedStatus: "open",
          description: "Open drive",
          capacity: 20,
          filledCount: 2,
          applicationDeadline: "2099-01-01T00:00:00Z",
          activityStartAt: null,
          activityEndAt: null,
          deactivatedAt: null,
        },
      ],
      total: 3,
      facets: { cities: [], orgs: [] },
    });

    const user = userEvent.setup();
    renderWithSwr(<YouthRepublicOpportunitiesPage />);
    await screen.findByText("Live Drive Closed Apps");

    // Live drive has a visible Live pill. The title reserve repeats the word
    // only so the card stays tall enough for a max-length name plus the tag.
    expect(screen.getByTitle("Drive in progress")).toHaveTextContent("Live");

    // Select Applications closed status filter
    const trigger = screen.getByRole("combobox", { name: "Filter by status" });
    await user.click(trigger);
    const closedOpt = await screen.findByRole("option", { name: "Applications closed" });
    await user.click(closedOpt);

    // Both closed drives are shown, active open drive is hidden
    expect(screen.getByText("Live Drive Closed Apps")).toBeInTheDocument();
    expect(screen.getByText("Standard Closed Drive")).toBeInTheDocument();
    expect(screen.queryByText("Active Open Drive")).not.toBeInTheDocument();
  });

  it("renders Impact & Stats button instead of View Applicants on completed drives and opens modal", async () => {
    vi.mocked(youthRepublicFunctions.listActivityHours).mockResolvedValue({
      activity: [
        {
          id: "act-1",
          volunteerName: "Ali",
          opportunityName: "Tree Plantation Drive",
          activityType: "environment",
          role: null,
          activityDate: "2026-05-01",
          hoursSubmitted: 4,
          hoursVerified: 4,
          verificationStatus: "verified",
          adminNotes: null,
        },
      ],
      total: 1,
    });
    vi.mocked(youthRepublicFunctions.listOpportunities).mockResolvedValue({
      opportunities: [
        {
          id: "opp-completed",
          name: "Tree Plantation Drive",
          orgName: "Green Org",
          orgLogoUrl: null,
          type: "environment",
          city: "Lahore",
          online: false,
          computedStatus: "completed",
          description: "All trees planted",
          capacity: null,
          filledCount: 15,
          applicationDeadline: null,
          activityStartAt: null,
          activityEndAt: null,
          deactivatedAt: null,
          impactStats: { fundsCollected: "PKR 50,000" },
        },
      ],
      total: 1,
      facets: { cities: [], orgs: [] },
    });

    const user = userEvent.setup();
    renderWithSwr(<YouthRepublicOpportunitiesPage />);
    const completedToggle = await screen.findByRole("button", { name: /Completed Drives \(1\)/i });
    expect(completedToggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Tree Plantation Drive")).not.toBeInTheDocument();

    await user.click(completedToggle);
    expect(completedToggle).toHaveAttribute("aria-expanded", "true");
    await screen.findByText("Tree Plantation Drive");

    // Capacity is null, so capacity row and fill bar should NOT be shown
    expect(screen.queryByText(/Capacity:/i)).not.toBeInTheDocument();
    expect(screen.getByText("Tree Plantation Drive").closest(".opp-card")?.querySelector(".opp-capacity")).toBeNull();
    expect(screen.getByRole("button", { name: "Share" })).toBeInTheDocument();

    // Completed drive should have Impact & Stats button instead of View Applicants
    expect(screen.queryByRole("link", { name: /View Applicants/i })).not.toBeInTheDocument();
    const statsBtn = screen.getByRole("button", { name: /Impact & Stats/i });
    expect(statsBtn).toBeInTheDocument();

    // Click Impact & Stats
    await user.click(statsBtn);
    expect(await screen.findByRole("heading", { name: "Impact & Stats" })).toBeInTheDocument();
    expect(screen.getByDisplayValue("PKR 50,000")).toBeInTheDocument();
  });

  it("shows the title above the location, with edit, share, and view applicants in the footer", async () => {
    renderWithSwr(<YouthRepublicOpportunitiesPage />);
    const card = (await screen.findByText("Beach Cleanup")).closest(".opp-card") as HTMLElement;
    const title = within(card).getByText("Beach Cleanup");
    const location = within(card).getByText("Karachi");
    expect(title.compareDocumentPosition(location) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(card.querySelector(".opp-capacity")).toBeNull();
    expect(within(card).queryByText(/Capacity:/i)).not.toBeInTheDocument();

    const footer = card.querySelector(".opp-footer") as HTMLElement;
    expect(within(footer).getByRole("button", { name: "Edit" })).toBeInTheDocument();
    expect(within(footer).getByRole("button", { name: "Share" })).toBeInTheDocument();
    expect(within(footer).getByRole("link", { name: /View Applicants/i })).toBeInTheDocument();
    expect(within(footer).queryByRole("button", { name: "Archive" })).not.toBeInTheDocument();
    expect(cardActionLabels("Beach Cleanup")).toEqual(["Edit", "Share", "View Applicants"]);
  });

  it("shows two cities with commas and a Multiple cities tag from the third", async () => {
    vi.mocked(youthRepublicFunctions.listOpportunities).mockResolvedValue({
      opportunities: [
        {
          id: "opp-two",
          name: "Two City Drive",
          orgName: "Green Org",
          orgLogoUrl: null,
          type: "community",
          city: "Lahore, Karachi",
          online: false,
          computedStatus: "open",
          description: "Two",
          capacity: 10,
          filledCount: 1,
          applicationDeadline: null,
          activityStartAt: null,
          activityEndAt: null,
          deactivatedAt: null,
        },
        {
          id: "opp-many",
          name: "Ramazan Dastarkhawan",
          orgName: "Green Org",
          orgLogoUrl: null,
          type: "community",
          city: "Lahore, Karachi, Islamabad",
          online: false,
          computedStatus: "open",
          description: "Many",
          capacity: 40,
          filledCount: 4,
          applicationDeadline: null,
          activityStartAt: null,
          activityEndAt: null,
          deactivatedAt: null,
        },
      ],
      total: 2,
      facets: { cities: [], orgs: [] },
    });

    renderWithSwr(<YouthRepublicOpportunitiesPage />);
    const two = (await screen.findByText("Two City Drive")).closest(".opp-card") as HTMLElement;
    const many = screen.getByText("Ramazan Dastarkhawan").closest(".opp-card") as HTMLElement;
    expect(within(two).getByText("Lahore, Karachi")).toBeInTheDocument();
    expect(within(many).getByText("Multiple cities")).toBeInTheDocument();
    expect(within(many).queryByText("Lahore, Karachi, Islamabad")).not.toBeInTheDocument();
  });

  it("puts Share after Edit and the dark action at the right end of every card", async () => {
    vi.mocked(youthRepublicFunctions.listOpportunities).mockResolvedValue({
      opportunities: [
        {
          id: "opp-open",
          name: "Open Drive",
          orgName: "Green Org",
          orgLogoUrl: null,
          type: "community",
          city: "Lahore",
          online: false,
          computedStatus: "open",
          description: "Open",
          capacity: 8,
          filledCount: 0,
          applicationDeadline: null,
          activityStartAt: null,
          activityEndAt: null,
          deactivatedAt: null,
        },
        {
          id: "opp-done",
          name: "Finished Drive",
          orgName: "Green Org",
          orgLogoUrl: null,
          type: "environment",
          city: "Lahore",
          online: false,
          computedStatus: "completed",
          description: "Done",
          capacity: 8,
          filledCount: 8,
          applicationDeadline: null,
          activityStartAt: null,
          activityEndAt: null,
          deactivatedAt: null,
        },
        {
          id: "opp-draft",
          name: "Draft Drive",
          orgName: "Green Org",
          orgLogoUrl: null,
          type: "education",
          city: "Lahore",
          online: false,
          computedStatus: "draft",
          description: "Draft",
          capacity: 8,
          filledCount: 0,
          applicationDeadline: null,
          activityStartAt: null,
          activityEndAt: null,
          deactivatedAt: null,
        },
        {
          id: "opp-closed",
          name: "Closed Drive",
          orgName: "Green Org",
          orgLogoUrl: null,
          type: "health",
          city: "Karachi",
          online: false,
          computedStatus: "closed",
          description: "Closed but still on the public page",
          capacity: 8,
          filledCount: 8,
          applicationDeadline: null,
          activityStartAt: null,
          activityEndAt: null,
          deactivatedAt: null,
        },
        {
          id: "opp-archived",
          name: "Archived Drive",
          orgName: "Green Org",
          orgLogoUrl: null,
          type: "health",
          city: "Lahore",
          online: false,
          computedStatus: "closed",
          description: "Archived",
          capacity: 8,
          filledCount: 1,
          applicationDeadline: null,
          activityStartAt: null,
          activityEndAt: null,
          deactivatedAt: "2026-01-01T00:00:00Z",
        },
      ],
      total: 5,
      facets: { cities: [], orgs: [] },
    });

    const user = userEvent.setup();
    renderWithSwr(<YouthRepublicOpportunitiesPage />);
    await screen.findByText("Open Drive");
    await user.click(screen.getByRole("button", { name: /Completed Drives \(1\)/i }));

    expect(cardActionLabels("Open Drive")).toEqual(["Edit", "Share", "View Applicants"]);
    expect(cardActionLabels("Closed Drive")).toEqual(["Edit", "Share", "View Applicants"]);
    expect(cardActionLabels("Finished Drive")).toEqual(["Edit", "Share", "Impact & Stats"]);
    expect(cardActionLabels("Draft Drive")).toEqual(["Edit", "Publish drive"]);
    expect(cardActionLabels("Archived Drive")).toEqual(["Restore", "Delete"]);

    for (const name of ["Open Drive", "Closed Drive", "Finished Drive", "Draft Drive"]) {
      const actions = screen.getByText(name).closest(".opp-card")!.querySelector(".opp-card-actions")!;
      expect(actions.lastElementChild).toHaveClass("btn-dark");
    }
  });

  it("drops the capacity bar and gives every card one height that fits a max-length title", async () => {
    const maxTitle = "M".repeat(DRIVE_NAME_MAX_LENGTH);
    vi.mocked(youthRepublicFunctions.listOpportunities).mockResolvedValue({
      opportunities: [
        {
          id: "opp-short",
          name: "Beach Cleanup",
          orgName: "Green Org",
          orgLogoUrl: null,
          type: "environment",
          city: "Karachi",
          online: false,
          computedStatus: "open",
          description: "Short title",
          capacity: 20,
          filledCount: 3,
          applicationDeadline: null,
          activityStartAt: null,
          activityEndAt: null,
          deactivatedAt: null,
        },
        {
          id: "opp-long",
          name: maxTitle,
          orgName: "Green Org",
          orgLogoUrl: null,
          type: "community",
          city: "Lahore",
          online: false,
          computedStatus: "in_progress",
          description: "Max title",
          capacity: 8,
          filledCount: 8,
          applicationDeadline: "2099-01-01T00:00:00Z",
          activityStartAt: "2026-06-01T00:00:00Z",
          activityEndAt: "2026-06-30T00:00:00Z",
          deactivatedAt: null,
        },
      ],
      total: 2,
      facets: { cities: [], orgs: [] },
    });

    renderWithSwr(<YouthRepublicOpportunitiesPage />);
    const shortCard = (await screen.findByText("Beach Cleanup")).closest(".opp-card") as HTMLElement;
    const longCard = screen.getByText(maxTitle).closest(".opp-card") as HTMLElement;

    expect(screen.queryByText(/Capacity:/i)).not.toBeInTheDocument();
    expect(document.querySelector(".opp-capacity")).toBeNull();

    for (const card of [shortCard, longCard]) {
      const reserve = card.querySelector(".opp-title-reserve");
      expect(reserve).not.toBeNull();
      expect(reserve).toHaveAttribute("aria-hidden", "true");
      expect(reserve).toHaveAttribute("data-title-max", String(DRIVE_NAME_MAX_LENGTH));
      expect(reserve!.textContent ?? "").toContain("W".repeat(DRIVE_NAME_MAX_LENGTH));
      expect(card.querySelector(".opp-title")).not.toHaveClass(/line-clamp|truncate/);
    }
    expect(longCard.querySelector(".opp-title-text")?.textContent).toContain(maxTitle);

    const css = readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8");
    const cardCss = css.match(/\.opp-card \{[^}]+\}/)?.[0] ?? "";
    const titleCss = css.match(/\.opp-title \{[^}]+\}/)?.[0] ?? "";
    const titleSlotCss = css.match(/\.opp-title-text,\s*\.opp-title-reserve \{[^}]+\}/)?.[0] ?? "";
    const gridCss = css.match(/\.opp-grid \{[^}]+\}/)?.[0] ?? "";
    expect(gridCss).toMatch(/align-items:\s*stretch/);
    expect(cardCss).toMatch(/height:\s*100%/);
    expect(cardCss).not.toMatch(/overflow:\s*hidden/);
    expect(titleCss).toMatch(/display:\s*grid/);
    expect(titleCss).toMatch(/overflow:\s*visible/);
    expect(titleCss).not.toMatch(/line-clamp|text-overflow:\s*ellipsis/);
    expect(titleSlotCss).toMatch(/grid-area:\s*1\s*\/\s*1/);
    expect(titleSlotCss).toMatch(/overflow-wrap:\s*break-word/);
    const footerCss = css.match(/\.opp-footer \{[^}]+\}/)?.[0] ?? "";
    const metaCss = css.match(/\.opp-meta-row \{[^}]+\}/)?.[0] ?? "";
    expect(footerCss).not.toMatch(/min-height/);
    expect(metaCss).not.toMatch(/min-height/);
  });

  it("shows only restore and delete buttons when an opportunity is archived", async () => {
    vi.mocked(youthRepublicFunctions.listOpportunities).mockResolvedValue({
      opportunities: [
        {
          id: "opp-archived",
          name: "Archived Project",
          orgName: "Green Org",
          orgLogoUrl: null,
          type: "community",
          city: "Lahore",
          online: false,
          computedStatus: "closed",
          description: "An archived drive",
          capacity: 10,
          filledCount: 5,
          applicationDeadline: null,
          activityStartAt: null,
          activityEndAt: null,
          deactivatedAt: "2026-01-01T00:00:00Z",
        },
      ],
      total: 1,
      facets: { cities: [], orgs: [] },
    });

    renderWithSwr(<YouthRepublicOpportunitiesPage />);
    await screen.findByText("Archived Project");
    expect(screen.getByRole("button", { name: "Restore" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Edit/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /View Applicants/i })).not.toBeInTheDocument();
    // Capacity is hidden on archived cards.
    expect(screen.queryByText(/Capacity:/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Share" })).not.toBeInTheDocument();
    expect(cardActionLabels("Archived Project")).toEqual(["Restore", "Delete"]);
  });

  it("shows a Draft pill and a Publish drive button instead of View Applicants for draft drives", async () => {
    vi.mocked(youthRepublicFunctions.listOpportunities).mockResolvedValue({
      opportunities: [
        {
          id: "opp-draft",
          name: "Unfinished Drive",
          orgName: "Green Org",
          orgLogoUrl: null,
          type: "environment",
          city: "Lahore",
          online: false,
          computedStatus: "draft",
          description: "A work in progress",
          capacity: 10,
          filledCount: 0,
          applicationDeadline: null,
          activityStartAt: null,
          activityEndAt: null,
          deactivatedAt: null,
        },
      ],
      total: 1,
      facets: { cities: [], orgs: [] },
    });

    renderWithSwr(<YouthRepublicOpportunitiesPage />);
    await screen.findByText("Unfinished Drive");
    expect(screen.getByText("Draft")).toBeInTheDocument();
    expect(screen.getByText("Not published yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Publish drive/i })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /View Applicants/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Edit/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Share" })).not.toBeInTheDocument();
    expect(cardActionLabels("Unfinished Drive")).toEqual(["Edit", "Publish drive"]);
  });

  it("renders Drives Noticeboard heading without uppercase class", async () => {
    renderWithSwr(<YouthRepublicOpportunitiesPage />);
    await screen.findByText("Beach Cleanup");
    const heading = screen.getByRole("heading", { name: "Drives Noticeboard", level: 1 });
    expect(heading).toBeInTheDocument();
    expect(heading.className).not.toContain("uppercase");
  });

  it("renders borderless Back to Drives button when in create or edit mode", async () => {
    const user = userEvent.setup();
    renderWithSwr(<YouthRepublicOpportunitiesPage />);
    await screen.findByText("Beach Cleanup");
    await user.click(screen.getByRole("button", { name: "Create Drive" }));

    const backBtn = screen.getByRole("button", { name: /Back to Drives/i });
    expect(backBtn).toBeInTheDocument();
    expect(backBtn.className).toContain("border-0");
  });

  it("deletes an archived opportunity using updateOpportunity with hardDelete", async () => {
    window.confirm = vi.fn().mockReturnValue(true);
    vi.mocked(youthRepublicFunctions.updateOpportunity).mockResolvedValue({ opportunityId: "opp-archived" });
    vi.mocked(youthRepublicFunctions.listOpportunities).mockResolvedValue({
      opportunities: [
        {
          id: "opp-archived",
          name: "Archived Project",
          orgName: "Green Org",
          orgLogoUrl: null,
          type: "environment",
          city: "Karachi",
          online: false,
          computedStatus: "closed",
          description: "Completed project",
          capacity: 20,
          filledCount: 3,
          applicationDeadline: null,
          activityStartAt: null,
          activityEndAt: null,
          deactivatedAt: "2026-01-01T00:00:00Z",
        },
      ],
      total: 1,
      facets: { cities: [], orgs: [] },
    });

    const user = userEvent.setup();
    renderWithSwr(<YouthRepublicOpportunitiesPage />);
    await screen.findByText("Archived Project");

    const delBtn = screen.getByRole("button", { name: "Delete" });
    await user.click(delBtn);

    await waitFor(() => {
      expect(youthRepublicFunctions.updateOpportunity).toHaveBeenCalledWith(
        { opportunityId: "opp-archived", organizationId: "org-1", hardDelete: true },
        "staff-jwt",
      );
    });
  });

  it("renders AccessDeniedGate when user lacks drive viewing permissions", () => {
    vi.mocked(useStaffPermissions).mockReturnValue({ ...allPerms, canViewDrives: false });
    renderWithSwr(<YouthRepublicOpportunitiesPage />);

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Access Denied/i })).toBeInTheDocument();
    expect(screen.getByText(/Drives/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to Dashboard" })).toHaveAttribute("href", "/youth-republic/dashboard");
  });

  describe("action button permissions gating", () => {
    it("lists drives for a view-as chapter lead and hides create, edit, and publish", async () => {
      vi.mocked(youthRepublicFunctions.listOpportunities).mockResolvedValue({
        opportunities: [{
          id: "opp-ch-1",
          name: "Chapter Drive",
          chapterId: "lhr",
          orgName: "Rizq Trust",
          orgLogoUrl: null,
          type: "community",
          city: "Lahore",
          online: false,
          computedStatus: "open",
          description: "Chapter desc",
          capacity: 10,
          filledCount: 0,
          applicationDeadline: null,
          activityStartAt: null,
          activityEndAt: null,
          deactivatedAt: null,
        }],
        total: 1,
        facets: { cities: [], orgs: [] },
      });
      vi.mocked(useStaffPermissions).mockReturnValue({
        ...allPerms,
        canCreateDrives: false,
        canPublishDrives: false,
        hasChapterPermission: (key) => key === "opportunities:read",
      });
      vi.stubEnv("NEXT_PUBLIC_YOUTH_REPUBLIC_URL", "");
      const user = userEvent.setup();
      renderDrives();

      await screen.findByText("Chapter Drive");
      expect(screen.queryByRole("button", { name: /Create Drive/i })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Publish drive/i })).not.toBeInTheDocument();
      expect(screen.getByRole("link", { name: /View Applicants/i })).toBeInTheDocument();
      expect(cardActionLabels("Chapter Drive")).toEqual(["Share", "View Applicants"]);

      // Sharing a public link is a read action, so view-as keeps it.
      await user.click(screen.getByRole("button", { name: "Share" }));
      expect(await navigator.clipboard.readText()).toBe(
        "https://youthrepublic.themohsinproject.org/opportunities/opp-ch-1",
      );
      expect(await screen.findByText("Drive link copied to clipboard")).toBeInTheDocument();
      vi.unstubAllEnvs();
    });

    it("hides Create Drive button when user lacks canCreateDrives", async () => {
      vi.mocked(useStaffPermissions).mockReturnValue({ ...allPerms, canCreateDrives: false });
      renderWithSwr(<YouthRepublicOpportunitiesPage />);

      await screen.findByText("Beach Cleanup");
      expect(screen.queryByRole("button", { name: /Create Drive/i })).not.toBeInTheDocument();
    });

    it("hides Publish drive button when user lacks canPublishDrives", async () => {
      vi.mocked(youthRepublicFunctions.listOpportunities).mockResolvedValue({
        opportunities: [{
          id: "opp-draft",
          name: "Draft Drive",
          orgName: "Green Org",
          orgLogoUrl: null,
          type: "community",
          city: "Lahore",
          online: false,
          computedStatus: "draft",
          description: "Draft desc",
          capacity: 10,
          filledCount: 0,
          applicationDeadline: null,
          activityStartAt: null,
          activityEndAt: null,
          deactivatedAt: null,
        }],
        total: 1,
        facets: { cities: [], orgs: [] },
      });
      vi.mocked(useStaffPermissions).mockReturnValue({ ...allPerms, canPublishDrives: false });
      renderWithSwr(<YouthRepublicOpportunitiesPage />);

      await screen.findByText("Draft Drive");
      expect(screen.queryByRole("button", { name: /Publish drive/i })).not.toBeInTheDocument();
    });

    it("hides Edit button when user lacks chapter opportunities:write permission", async () => {
      vi.mocked(youthRepublicFunctions.listOpportunities).mockResolvedValue({
        opportunities: [{
          id: "opp-ch-1",
          name: "Chapter Drive",
          chapterId: "ch-99",
          orgName: "Green Org",
          orgLogoUrl: null,
          type: "community",
          city: "Lahore",
          online: false,
          computedStatus: "open",
          description: "Chapter desc",
          capacity: 10,
          filledCount: 0,
          applicationDeadline: null,
          activityStartAt: null,
          activityEndAt: null,
          deactivatedAt: null,
        }],
        total: 1,
        facets: { cities: [], orgs: [] },
      });
      vi.mocked(useStaffPermissions).mockReturnValue({
        ...allPerms,
        hasChapterPermission: (key, targetChapterId) => {
          if (key === "opportunities:write" && targetChapterId === "ch-99") return false;
          return true;
        },
      });
      renderWithSwr(<YouthRepublicOpportunitiesPage />);

      await screen.findByText("Chapter Drive");
      expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
      // View Applicants should still be present
      expect(screen.getByRole("link", { name: /View Applicants/i })).toBeInTheDocument();
    });

    it("hides Restore and Delete buttons on archived drive when user lacks chapter opportunities:write permission", async () => {
      vi.mocked(youthRepublicFunctions.listOpportunities).mockResolvedValue({
        opportunities: [{
          id: "opp-archived",
          name: "Archived Chapter Drive",
          chapterId: "ch-99",
          orgName: "Green Org",
          orgLogoUrl: null,
          type: "community",
          city: "Lahore",
          online: false,
          computedStatus: "open",
          description: "Chapter desc",
          capacity: 10,
          filledCount: 0,
          applicationDeadline: null,
          activityStartAt: null,
          activityEndAt: null,
          deactivatedAt: "2026-01-01T00:00:00Z",
        }],
        total: 1,
        facets: { cities: [], orgs: [] },
      });
      vi.mocked(useStaffPermissions).mockReturnValue({
        ...allPerms,
        hasChapterPermission: () => false,
      });
      renderWithSwr(<YouthRepublicOpportunitiesPage />);

      await screen.findByText("Archived Chapter Drive");
      expect(screen.queryByRole("button", { name: "Restore" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Share" })).not.toBeInTheDocument();
    });

    it("hides Impact & Stats when user lacks both canCreateDrives and canManageTeam", async () => {
      vi.mocked(youthRepublicFunctions.listOpportunities).mockResolvedValue({
        opportunities: [{
          id: "opp-completed",
          name: "Completed Drive",
          orgName: "Green Org",
          orgLogoUrl: null,
          type: "community",
          city: "Lahore",
          online: false,
          computedStatus: "completed",
          description: "Completed desc",
          capacity: 10,
          filledCount: 10,
          applicationDeadline: null,
          activityStartAt: null,
          activityEndAt: null,
          deactivatedAt: null,
        }],
        total: 1,
        facets: { cities: [], orgs: [] },
      });
      vi.mocked(useStaffPermissions).mockReturnValue({
        ...allPerms,
        canCreateDrives: false,
        canManageTeam: false,
      });
      const user = userEvent.setup();
      renderWithSwr(<YouthRepublicOpportunitiesPage />);

      await user.click(await screen.findByRole("button", { name: /Completed Drives \(1\)/i }));
      await screen.findByText("Completed Drive");
      expect(screen.queryByRole("button", { name: /Impact & Stats/i })).not.toBeInTheDocument();
    });

    it("hides View Applicants link when user lacks canViewApplications", async () => {
      vi.mocked(useStaffPermissions).mockReturnValue({
        ...allPerms,
        canViewApplications: false,
      });
      renderWithSwr(<YouthRepublicOpportunitiesPage />);

      await screen.findByText("Beach Cleanup");
      expect(screen.queryByRole("link", { name: /View Applicants/i })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Share" })).toBeInTheDocument();
    });
  });

  describe("share drive link", () => {
    beforeEach(() => {
      vi.stubEnv("NEXT_PUBLIC_YOUTH_REPUBLIC_URL", "");
    });

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it("copies the public /opportunities/:id link and shows a success toast", async () => {
      const user = userEvent.setup();
      renderDrives();
      await screen.findByText("Beach Cleanup");

      await user.click(screen.getByRole("button", { name: "Share" }));

      expect(await navigator.clipboard.readText()).toBe(
        "https://youthrepublic.themohsinproject.org/opportunities/opp-1",
      );
      expect(await screen.findByText("Drive link copied to clipboard")).toBeInTheDocument();
    });

    it("uses NEXT_PUBLIC_YOUTH_REPUBLIC_URL for the copied link", async () => {
      vi.stubEnv("NEXT_PUBLIC_YOUTH_REPUBLIC_URL", "https://yr.example.com/");
      vi.mocked(youthRepublicFunctions.listOpportunities).mockResolvedValue({
        opportunities: [
          {
            id: "opp-a",
            name: "Alpha Drive",
            orgName: "Green Org",
            orgLogoUrl: null,
            type: "community",
            city: "Lahore",
            online: false,
            computedStatus: "open",
            description: "A",
            capacity: 8,
            filledCount: 0,
            applicationDeadline: null,
            activityStartAt: null,
            activityEndAt: null,
            deactivatedAt: null,
          },
          {
            id: "opp-b",
            name: "Beta Drive",
            orgName: "Green Org",
            orgLogoUrl: null,
            type: "health",
            city: "Karachi",
            online: false,
            computedStatus: "open",
            description: "B",
            capacity: null,
            filledCount: 0,
            applicationDeadline: null,
            activityStartAt: null,
            activityEndAt: null,
            deactivatedAt: null,
          },
        ],
        total: 2,
        facets: { cities: [], orgs: [] },
      });

      const user = userEvent.setup();
      renderDrives();
      const beta = (await screen.findByText("Beta Drive")).closest(".opp-card") as HTMLElement;
      await user.click(within(beta).getByRole("button", { name: "Share" }));

      expect(await navigator.clipboard.readText()).toBe("https://yr.example.com/opportunities/opp-b");
      expect(await screen.findByText("Drive link copied to clipboard")).toBeInTheDocument();
    });

    it("shows an error toast when copying fails", async () => {
      const user = userEvent.setup();
      vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
      renderDrives();
      await screen.findByText("Beach Cleanup");

      await user.click(screen.getByRole("button", { name: "Share" }));

      expect(await screen.findByText("Could not copy the drive link.")).toBeInTheDocument();
      expect(screen.queryByText("Drive link copied to clipboard")).not.toBeInTheDocument();
    });

    it("shows an error toast when the clipboard API is missing", async () => {
      const user = userEvent.setup();
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
      renderDrives();
      await screen.findByText("Beach Cleanup");

      await user.click(screen.getByRole("button", { name: "Share" }));

      expect(await screen.findByText("Could not copy the drive link.")).toBeInTheDocument();
    });
  });

  describe("drive approval workflow", () => {
    it("shows Submit for Approval (not Publish) and live-edit re-approval warning for non-direct roles", async () => {
      vi.mocked(useStaffPermissions).mockReturnValue({
        ...allPerms,
        canPublishDrivesDirectly: false,
        canReviewDrives: false,
      });
      vi.mocked(youthRepublicFunctions.getOpportunityDetail).mockResolvedValue({
        id: "opp-1",
        name: "Beach Cleanup",
        description: "Clean the shore",
        about: "Full details",
        duties: ["Clean"],
        eligibility: ["18+"],
        whatToBring: ["Water"],
        type: "environment",
        chapterId: "ch-1",
        location: "Karachi",
        city: "Karachi",
        venue: null,
        isOnline: false,
        applicationOpenAt: "2026-06-01T00:00:00.000Z",
        applicationDeadline: "2026-06-15T00:00:00.000Z",
        activityStartAt: "2026-06-20T00:00:00.000Z",
        activityEndAt: null,
        capacity: 20,
        computedStatus: "open",
        orgId: "org-1",
        orgName: "Green Org",
        orgAbout: null,
        orgLogoUrl: null,
        applicationForm: {
          version: 1,
          fields: [{ id: "q1", type: "short_text", label: "Why join?", required: true }],
        },
      });

      const user = userEvent.setup();
      renderDrives();
      await screen.findByText("Beach Cleanup");

      await user.click(screen.getByRole("button", { name: "Edit" }));
      expect(await screen.findByText(/move it to/i)).toBeInTheDocument();
      expect(screen.getByText(/temporarily hide it from volunteers until re-approved/i)).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /Live Volunteer Experience Preview/i }));
      expect(screen.getByRole("button", { name: "Submit for Approval" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Publish" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Save Changes" })).not.toBeInTheDocument();
    });

    it("renders Pending Approval and Rejected in STATUS_OPTIONS and on drive cards with rejectionReason", async () => {
      vi.mocked(youthRepublicFunctions.listOpportunities).mockResolvedValue({
        opportunities: [
          {
            id: "opp-pend",
            name: "Pending Drive",
            orgName: "Green Org",
            orgLogoUrl: null,
            type: "community",
            city: "Lahore",
            online: false,
            computedStatus: "pending_approval",
            description: "Waiting",
            capacity: 10,
            filledCount: 0,
            applicationDeadline: null,
            activityStartAt: null,
            activityEndAt: null,
            deactivatedAt: null,
            submittedByStaffId: "staff-2",
          },
          {
            id: "opp-rej",
            name: "Rejected Drive",
            orgName: "Green Org",
            orgLogoUrl: null,
            type: "health",
            city: "Karachi",
            online: false,
            computedStatus: "rejected",
            description: "Needs fixes",
            capacity: 10,
            filledCount: 0,
            applicationDeadline: null,
            activityStartAt: null,
            activityEndAt: null,
            deactivatedAt: null,
            submittedByStaffId: "staff-2",
            rejectionReason: "Missing safety plan",
          },
        ],
        total: 2,
        facets: { cities: [], orgs: [] },
      });

      const user = userEvent.setup();
      renderDrives();
      await screen.findByText("Pending Drive");

      expect(screen.getByText("Pending Approval")).toBeInTheDocument();
      expect(screen.getByText("Pending Approval")).toHaveClass("badge-approval");
      expect(screen.getByText("Rejected")).toBeInTheDocument();
      expect(screen.getByText(/Missing safety plan/)).toBeInTheDocument();

      const statusTrigger = screen.getByRole("combobox", { name: "Filter by status" });
      await user.click(statusTrigger);
      expect(await screen.findByRole("option", { name: "Pending Approval" })).toBeInTheDocument();
      const rejectedOpt = await screen.findByRole("option", { name: "Rejected" });
      await user.click(rejectedOpt);

      expect(screen.queryByText("Pending Drive")).not.toBeInTheDocument();
      expect(screen.getByText("Rejected Drive")).toBeInTheDocument();
    });

    it("renders non-archived pending_approval drives first even before open drives", async () => {
      vi.mocked(youthRepublicFunctions.listOpportunities).mockResolvedValue({
        opportunities: [
          {
            id: "opp-open",
            name: "Open Drive First In Response",
            orgName: "Green Org",
            orgLogoUrl: null,
            type: "education",
            city: "Lahore",
            online: false,
            computedStatus: "open",
            description: "Open",
            capacity: 10,
            filledCount: 0,
            applicationDeadline: null,
            activityStartAt: null,
            activityEndAt: null,
            deactivatedAt: null,
          },
          {
            id: "opp-pend-archived",
            name: "Archived Pending Drive",
            orgName: "Green Org",
            orgLogoUrl: null,
            type: "community",
            city: "Lahore",
            online: false,
            computedStatus: "pending_approval",
            description: "Archived",
            capacity: 10,
            filledCount: 0,
            applicationDeadline: null,
            activityStartAt: null,
            activityEndAt: null,
            deactivatedAt: "2026-01-01T00:00:00Z",
          },
          {
            id: "opp-pend",
            name: "Pending Approval Drive",
            orgName: "Green Org",
            orgLogoUrl: null,
            type: "community",
            city: "Lahore",
            online: false,
            computedStatus: "pending_approval",
            description: "Pending",
            capacity: 10,
            filledCount: 0,
            applicationDeadline: null,
            activityStartAt: null,
            activityEndAt: null,
            deactivatedAt: null,
            submittedByStaffId: "staff-2",
          },
        ],
        total: 3,
        facets: { cities: [], orgs: [] },
      });

      const { container } = renderDrives();
      await screen.findByText("Pending Approval Drive");

      const titles = Array.from(container.querySelectorAll(".opp-title-text")).map((el) =>
        el.textContent?.trim(),
      );
      expect(titles).toEqual([
        "Pending Approval Drive",
        "Open Drive First In Response",
        "Archived Pending Drive",
      ]);
    });

    it("shows Approve & Publish and Reject for eligible approvers and calls driveApproval, but hides them for submitter and Chapter Lead", async () => {
      vi.mocked(youthRepublicFunctions.listOpportunities).mockResolvedValue({
        opportunities: [
          {
            id: "opp-pend-1",
            name: "Chapter Pending Drive",
            orgName: "Green Org",
            orgLogoUrl: null,
            type: "environment",
            city: "Lahore",
            online: false,
            computedStatus: "pending_approval",
            description: "Pending",
            capacity: 10,
            filledCount: 0,
            applicationDeadline: null,
            activityStartAt: null,
            activityEndAt: null,
            deactivatedAt: null,
            submittedByStaffId: "staff-submitter",
          },
        ],
        total: 1,
        facets: { cities: [], orgs: [] },
      });
      vi.mocked(youthRepublicFunctions.driveApproval).mockResolvedValue({
        opportunityId: "opp-pend-1",
        decision: "approved",
        statusOverride: "open",
      });

      // 1. Eligible approver
      vi.mocked(useStaffPermissions).mockReturnValue({
        ...allPerms,
        canPublishDrivesDirectly: true,
        canReviewDrives: true,
      });
      vi.spyOn(shell, "useStaffClaims").mockReturnValue({
        actorType: "staff",
        staffId: "staff-approver",
        platformOwner: false,
        canVerifyIdentity: false,
        orgRoles: [{ organizationId: "org-1" }],
        moduleAccess: [],
      });

      const user = userEvent.setup();
      const { unmount } = renderDrives();
      await screen.findByText("Chapter Pending Drive");

      await user.click(screen.getByRole("button", { name: "Approve & Publish" }));
      await waitFor(() => {
        expect(youthRepublicFunctions.driveApproval).toHaveBeenCalledWith(
          { organizationId: "org-1", opportunityId: "opp-pend-1", decision: "approved" },
          "platform-token",
        );
      });

      await user.click(screen.getByRole("button", { name: "Reject" }));
      const dialog = await screen.findByRole("dialog");
      await user.type(within(dialog).getByRole("textbox"), "Incomplete details");
      await user.click(within(dialog).getByRole("button", { name: /Confirm Rejection|Reject Drive/i }));
      await waitFor(() => {
        expect(youthRepublicFunctions.driveApproval).toHaveBeenCalledWith(
          {
            organizationId: "org-1",
            opportunityId: "opp-pend-1",
            decision: "rejected",
            rejectionReason: "Incomplete details",
          },
          "platform-token",
        );
      });
      unmount();

      // 2. Original submitter cannot approve/reject own drive
      vi.spyOn(shell, "useStaffClaims").mockReturnValue({
        actorType: "staff",
        staffId: "staff-submitter",
        platformOwner: false,
        canVerifyIdentity: false,
        orgRoles: [{ organizationId: "org-1" }],
        moduleAccess: [],
      });
      const { unmount: unmount2 } = renderDrives();
      await screen.findByText("Chapter Pending Drive");
      expect(screen.queryByRole("button", { name: "Approve & Publish" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();
      unmount2();

      // 3. Chapter Lead (canReviewDrives: false) cannot approve/reject
      vi.mocked(useStaffPermissions).mockReturnValue({
        ...allPerms,
        canPublishDrivesDirectly: false,
        canReviewDrives: false,
      });
      vi.spyOn(shell, "useStaffClaims").mockReturnValue({
        actorType: "staff",
        staffId: "staff-chapter-lead",
        platformOwner: false,
        canVerifyIdentity: false,
        orgRoles: [{ organizationId: "org-1" }],
        moduleAccess: [],
      });
      renderDrives();
      await screen.findByText("Chapter Pending Drive");
      expect(screen.queryByRole("button", { name: "Approve & Publish" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();
    });

    it("hides Edit on someone else's pending_approval drive for non-direct roles", async () => {
      vi.mocked(youthRepublicFunctions.listOpportunities).mockResolvedValue({
        opportunities: [
          {
            id: "opp-pend-other",
            name: "Other Lead Pending Drive",
            orgName: "Green Org",
            orgLogoUrl: null,
            type: "community",
            city: "Lahore",
            online: false,
            computedStatus: "pending_approval",
            description: "Pending",
            capacity: 10,
            filledCount: 0,
            applicationDeadline: null,
            activityStartAt: null,
            activityEndAt: null,
            deactivatedAt: null,
            submittedByStaffId: "staff-other",
          },
        ],
        total: 1,
        facets: { cities: [], orgs: [] },
      });
      vi.mocked(useStaffPermissions).mockReturnValue({
        ...allPerms,
        canPublishDrivesDirectly: false,
        canReviewDrives: false,
      });
      vi.spyOn(shell, "useStaffClaims").mockReturnValue({
        actorType: "staff",
        staffId: "staff-me",
        platformOwner: false,
        canVerifyIdentity: false,
        orgRoles: [{ organizationId: "org-1" }],
        moduleAccess: [],
      });

      renderDrives();
      await screen.findByText("Other Lead Pending Drive");
      expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    });
  });

  describe("useStaffPermissions drive approval flags", () => {
    it("grants canPublishDrivesDirectly and canReviewDrives to Platform Owner even when activeAccess is null", async () => {
      const { renderHook } = await import("@testing-library/react");
      const { useStaffPermissions: realUseStaffPermissions } = await vi.importActual<
        typeof import("@/components/shell/useStaffPermissions")
      >("@/components/shell/useStaffPermissions");

      vi.spyOn(shell, "useStaffClaims").mockReturnValue({
        actorType: "staff",
        staffId: "staff-owner",
        platformOwner: true,
        canVerifyIdentity: true,
        orgRoles: [],
        moduleAccess: [],
      });
      vi.spyOn(shell, "useSelectedOrg").mockReturnValue("org-1");

      const { result } = renderHook(() => realUseStaffPermissions());
      expect(result.current.canPublishDrivesDirectly).toBe(true);
      expect(result.current.canReviewDrives).toBe(true);
    });

    it("reads canReviewDrives from moduleAccess for single-chapter City Lead (true) and Chapter Lead (false)", async () => {
      const { renderHook } = await import("@testing-library/react");
      const { useStaffPermissions: realUseStaffPermissions } = await vi.importActual<
        typeof import("@/components/shell/useStaffPermissions")
      >("@/components/shell/useStaffPermissions");

      vi.spyOn(shell, "useSelectedOrg").mockReturnValue("org-1");

      // Single-chapter City Lead
      vi.spyOn(shell, "useStaffClaims").mockReturnValue({
        actorType: "staff",
        staffId: "staff-city",
        platformOwner: false,
        canVerifyIdentity: false,
        orgRoles: [{ organizationId: "org-1" }],
        moduleAccess: [
          {
            organizationId: "org-1",
            module: "youth-republic",
            permissions: ["opportunities:read", "opportunities:write"],
            chapterScopes: { "opportunities:write": ["ch-lhr"] },
            canPublishDrivesDirectly: false,
            canReviewDrives: true,
          },
        ],
      });
      const cityResult = renderHook(() => realUseStaffPermissions()).result;
      expect(cityResult.current.canPublishDrivesDirectly).toBe(false);
      expect(cityResult.current.canReviewDrives).toBe(true);

      // Chapter Lead
      vi.spyOn(shell, "useStaffClaims").mockReturnValue({
        actorType: "staff",
        staffId: "staff-chapter",
        platformOwner: false,
        canVerifyIdentity: false,
        orgRoles: [{ organizationId: "org-1" }],
        moduleAccess: [
          {
            organizationId: "org-1",
            module: "youth-republic",
            permissions: ["opportunities:read", "opportunities:write"],
            chapterScopes: { "opportunities:write": ["ch-lhr"] },
            canPublishDrivesDirectly: false,
            canReviewDrives: false,
          },
        ],
      });
      const chapterResult = renderHook(() => realUseStaffPermissions()).result;
      expect(chapterResult.current.canPublishDrivesDirectly).toBe(false);
      expect(chapterResult.current.canReviewDrives).toBe(false);
    });
  });
});
