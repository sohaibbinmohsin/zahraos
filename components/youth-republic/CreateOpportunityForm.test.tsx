import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { CreateOpportunityForm } from "./CreateOpportunityForm";
import * as youthRepublicFunctions from "@/lib/youthRepublicFunctions";
import * as platformFunctions from "@/lib/platformFunctions";
import * as appShell from "@/components/shell/AppShell";
import type { StaffTokenClaims } from "@/lib/staffToken";

vi.mock("@/lib/youthRepublicFunctions");
vi.mock("@/lib/platformFunctions", () => ({
  listChapters: vi.fn().mockResolvedValue({ chapters: [] }),
}));
vi.mock("@/components/shell/AppShell", () => ({
  useStaffClaims: vi.fn(),
}));

async function selectCustomOption(user: ReturnType<typeof userEvent.setup>, label: string | RegExp, optionName: string | RegExp) {
  const trigger = screen.getByLabelText(label);
  await user.click(trigger);
  const opt = await screen.findByRole("option", { name: optionName });
  await user.click(opt);
}

// Every Step 1 field is now mandatory before the form lets you advance.
// This fills the ones a test doesn't set explicitly so it can reach Step 2.
async function fillStep1(user: ReturnType<typeof userEvent.setup>) {
  const nameInput = screen.getByLabelText("Name") as HTMLInputElement;
  if (!nameInput.value) await user.type(nameInput, "Test Opportunity");
  const cityInput = screen.queryByLabelText("City");
  if (cityInput && !(cityInput as HTMLInputElement).value) {
    await user.type(cityInput, "Karachi");
    await user.click(await screen.findByRole("option", { name: /^Karachi/ }));
  }
  const cap = screen.getByLabelText(/Target Volunteer Capacity/);
  await user.clear(cap);
  await user.type(cap, "25");
  for (const label of ["Applications Open", "Application Deadline", "Drive Start Date"]) {
    await user.type(screen.getByLabelText(label), "2026-06-01");
  }
  // End date is optional; fill it so edit/preview tests still exercise it.
  await user.type(screen.getByLabelText(/Drive End Date/i), "2026-06-01");
  await user.type(screen.getByPlaceholderText(/Pack and distribute ration hampers/i), "One-line summary of the drive");
  await user.type(screen.getByPlaceholderText(/Shift times, meeting point/i), "Full details about the drive");
  await user.type(screen.getByLabelText(/Key Volunteer Duties/i), "Pack hampers");
  await user.type(screen.getByLabelText(/Eligibility & Requirements/i), "18 or older");
  await user.type(screen.getByLabelText(/What Volunteers Should Bring/i), "CNIC");
}

function makeClaims(chapterScopes?: Record<string, string[]>): StaffTokenClaims {
  return {
    actorType: "staff",
    staffId: "staff-1",
    platformOwner: false,
    canVerifyIdentity: false,
    orgRoles: [{ organizationId: "org-1" }],
    moduleAccess: [
      {
        organizationId: "org-1",
        module: "youth-republic",
        permissions: ["opportunities:write"],
        ...(chapterScopes ? { chapterScopes } : {}),
      },
    ],
  };
}

describe("CreateOpportunityForm", () => {
  beforeEach(() => {
    vi.mocked(youthRepublicFunctions.createOpportunity).mockReset();
    vi.mocked(youthRepublicFunctions.updateOpportunity).mockReset();
    vi.mocked(platformFunctions.listChapters).mockReset();
    vi.mocked(platformFunctions.listChapters).mockResolvedValue({ chapters: [] });
    vi.mocked(appShell.useStaffClaims).mockReset();
    vi.mocked(appShell.useStaffClaims).mockReturnValue(null);
  });

  it("proceeds through steps and submits name and type to createOpportunity", async () => {
    vi.mocked(youthRepublicFunctions.createOpportunity).mockResolvedValue({ opportunityId: "opp-1" });
    const onCreated = vi.fn();
    const user = userEvent.setup();

    render(<CreateOpportunityForm organizationId="org-1" staffToken="staff-jwt" accessToken={null} onCreated={onCreated} />);

    await user.type(screen.getByLabelText("Name"), "Beach Cleanup");
    await selectCustomOption(user, "Type", "Environment & Climate Action");
    await fillStep1(user);
    await user.click(screen.getByRole("button", { name: /Proceed to Application Form Builder/i }));
    // Publishing requires at least one Step 2 question.
    await user.click(screen.getByRole("button", { name: /\+ Add Question/i }));
    await user.click(screen.getByRole("button", { name: /Preview Live Volunteer Experience/i }));
    await user.click(screen.getByRole("button", { name: "Create drive" }));

    await waitFor(() => {
      expect(youthRepublicFunctions.createOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({ organizationId: "org-1", name: "Beach Cleanup", type: "environment" }),
        "staff-jwt",
      );
      expect(onCreated).toHaveBeenCalled();
    });
  }, 15000);

  it("blocks Step 2 until every Step 1 field is filled, then surfaces per-field hints", async () => {
    const user = userEvent.setup();
    render(<CreateOpportunityForm organizationId="org-1" staffToken="staff-jwt" accessToken={null} onCreated={vi.fn()} />);

    await user.type(screen.getByLabelText("Name"), "Half-filled Drive");
    await user.click(screen.getByRole("button", { name: /Proceed to Application Form Builder/i }));

    // Still on Step 1 — no form-builder controls, and a blocking message shows.
    expect(screen.queryByRole("button", { name: /\+ Add Question/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Complete every field in Step 1/i)).toBeInTheDocument();
    expect(screen.getAllByText("Pick a date.").length).toBeGreaterThan(0);
    expect(screen.getByText("Add a one-line summary.")).toBeInTheDocument();

    await fillStep1(user);
    await user.click(screen.getByRole("button", { name: /Proceed to Application Form Builder/i }));
    expect(await screen.findByRole("button", { name: /\+ Add Question/i })).toBeInTheDocument();
  });

  it("saves as draft in one atomic create call (statusOverride: draft, no follow-up update)", async () => {
    vi.mocked(youthRepublicFunctions.createOpportunity).mockResolvedValue({ opportunityId: "opp-new" });
    vi.mocked(youthRepublicFunctions.updateOpportunity).mockResolvedValue({ opportunityId: "opp-new" });
    const onCreated = vi.fn();
    const user = userEvent.setup();

    render(<CreateOpportunityForm organizationId="org-1" staffToken="staff-jwt" accessToken={null} onCreated={onCreated} />);

    await user.type(screen.getByLabelText("Name"), "Draft Food Drive");
    await user.click(screen.getByRole("button", { name: "Save draft" }));

    await waitFor(() => {
      expect(youthRepublicFunctions.createOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Draft Food Drive", statusOverride: "draft" }),
        "staff-jwt",
      );
      expect(onCreated).toHaveBeenCalled();
    });
    expect(youthRepublicFunctions.updateOpportunity).not.toHaveBeenCalled();
  });

  it("renders red Archive button, no Cancel button, and renders Update changes instead of Save draft when live", async () => {
    window.confirm = vi.fn().mockReturnValue(true);
    vi.mocked(youthRepublicFunctions.updateOpportunity).mockResolvedValue({ opportunityId: "opp-live" });
    const onCreated = vi.fn();
    const user = userEvent.setup();

    render(
      <CreateOpportunityForm
        organizationId="org-1"
        staffToken="staff-jwt"
        accessToken={null}
        onCreated={onCreated}
        onCancel={vi.fn()}
        initialOpportunity={{
          id: "opp-live",
          name: "Live Food Drive",
          type: "community",
          computedStatus: "open",
        }}
      />,
    );

    const archiveBtn = screen.getByRole("button", { name: "Archive" });
    expect(archiveBtn).toBeInTheDocument();
    expect(archiveBtn.className).toContain("btn-danger");
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save draft" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create drive" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Update changes" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Proceed to Application Form Builder/i })).toBeInTheDocument();

    await user.click(archiveBtn);
    await waitFor(() => {
      expect(youthRepublicFunctions.updateOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({ opportunityId: "opp-live", deactivatedAt: expect.any(String) }),
        "staff-jwt",
      );
      expect(onCreated).toHaveBeenCalled();
    });
  });

  it("updates live opportunity directly from Step 1 when clicking Update changes", async () => {
    vi.mocked(youthRepublicFunctions.updateOpportunity).mockResolvedValue({ opportunityId: "opp-live" });
    const onCreated = vi.fn();
    const user = userEvent.setup();

    render(
      <CreateOpportunityForm
        organizationId="org-1"
        staffToken="staff-jwt"
        accessToken={null}
        onCreated={onCreated}
        initialOpportunity={{
          id: "opp-live",
          name: "Live Food Drive",
          type: "community",
          computedStatus: "open",
        }}
      />,
    );

    await user.clear(screen.getByLabelText("Name"));
    await user.type(screen.getByLabelText("Name"), "Updated Live Drive");
    await user.click(screen.getByRole("button", { name: "Update changes" }));

    await waitFor(() => {
      expect(youthRepublicFunctions.updateOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({ opportunityId: "opp-live", name: "Updated Live Drive" }),
        "staff-jwt",
      );
      expect(onCreated).toHaveBeenCalled();
    });
  });

  it("enforces character limit on name (80) and description (200)", async () => {
    render(<CreateOpportunityForm organizationId="org-1" staffToken="staff-jwt" accessToken={null} onCreated={vi.fn()} />);

    const nameInput = screen.getByLabelText("Name");
    expect(nameInput).toHaveAttribute("maxLength", "80");
    expect(screen.getByText("0/80")).toBeInTheDocument();

    const descInput = screen.getByPlaceholderText(/Pack and distribute ration hampers/i);
    expect(descInput).toHaveAttribute("maxLength", "200");
    expect(screen.getByText("0/200")).toBeInTheDocument();
  });

  it("renders Update changes on Step 2 when editing a live opportunity", async () => {
    const user = userEvent.setup();

    render(
      <CreateOpportunityForm
        organizationId="org-1"
        staffToken="staff-jwt"
        accessToken={null}
        onCreated={vi.fn()}
        initialOpportunity={{
          id: "opp-live",
          name: "Live Food Drive",
          type: "community",
          computedStatus: "open",
        }}
      />,
    );

    await fillStep1(user);
    await user.click(screen.getByRole("button", { name: /Proceed to Application Form Builder/i }));

    expect(screen.getByRole("button", { name: /Back to Specifications/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Update changes" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Preview Live Volunteer Experience/i })).toBeInTheDocument();
  });

  it("hides City and Venue when Delivery Format is online, and allows city selection when onsite", async () => {
    const user = userEvent.setup();

    render(
      <CreateOpportunityForm
        organizationId="org-1"
        staffToken="staff-jwt"
        accessToken={null}
        onCreated={vi.fn()}
      />,
    );

    // Initially onsite: city and venue inputs are visible
    const cityInput = screen.getByLabelText("City");
    expect(cityInput).toBeInTheDocument();
    expect(screen.getByLabelText(/Venue/i)).toBeInTheDocument();

    // Type to filter cities
    await user.type(cityInput, "Laho");
    expect(screen.getByRole("option", { name: /Lahore/i })).toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: /Lahore/i }));
    expect(cityInput).toHaveValue("Lahore");

    // Switch to Virtual / Online Volunteer Role
    await selectCustomOption(user, "Delivery Format", "Virtual / Online Volunteer Role");
    expect(screen.queryByLabelText("City")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Venue/i)).not.toBeInTheDocument();

    // Switch back to onsite
    await selectCustomOption(user, "Delivery Format", "On-Site (Physical Venue)");
    expect(screen.getByLabelText("City")).toBeInTheDocument();
    expect(screen.getByLabelText(/Venue/i)).toBeInTheDocument();
  });

  it("ensures Step 1 bottom action buttons container is right-aligned", () => {
    render(
      <CreateOpportunityForm
        organizationId="org-1"
        staffToken="staff-jwt"
        accessToken={null}
        onCreated={vi.fn()}
      />,
    );

    const proceedBtn = screen.getByRole("button", { name: /Proceed to Application Form Builder/i });
    const actionsRow = proceedBtn.closest(".step-actions-row");
    expect(actionsRow).toBeInTheDocument();
    expect(actionsRow?.className).toContain("justify-end");
    expect(actionsRow).toHaveStyle({ justifyContent: "flex-end" });
    const buttonsWrapper = proceedBtn.closest(".ml-auto");
    expect(buttonsWrapper).toBeInTheDocument();
    expect(buttonsWrapper).toHaveStyle({ marginLeft: "auto" });
  });

  it("supports reordering questions and styles required tick with brand-checkbox", async () => {
    const user = userEvent.setup();

    render(
      <CreateOpportunityForm
        organizationId="org-1"
        staffToken="staff-jwt"
        accessToken={null}
        onCreated={vi.fn()}
      />,
    );

    // Go to Step 2 Form Builder
    await fillStep1(user);
    await user.click(screen.getByRole("button", { name: /Proceed to Application Form Builder/i }));

    // Add two questions
    await user.click(screen.getByRole("button", { name: /\+ Add Question/i }));
    await user.click(screen.getByRole("button", { name: /\+ Add Question/i }));

    // Check brand-checkbox styling on Required Question checkbox
    const requiredCheckboxes = screen.getAllByRole("checkbox");
    expect(requiredCheckboxes.length).toBeGreaterThan(0);
    expect(requiredCheckboxes[0].className).toContain("brand-checkbox");

    // Toggle required question
    await user.click(requiredCheckboxes[0]);
    expect(requiredCheckboxes[0]).toBeChecked();

    // Check drag handles and reordering buttons exist
    const dragHandles = screen.getAllByTitle("Drag to reorder questions");
    expect(dragHandles.length).toBeGreaterThan(0);

    // Question 1 should be #1 initially
    expect(screen.getByText("#1")).toBeInTheDocument();
    expect(screen.getByText("#2")).toBeInTheDocument();

    // Click Move down on first question
    const moveDownBtns = screen.getAllByTitle("Move question down");
    await user.click(moveDownBtns[0]);

    // Cards have reordered
    const reorderedHandles = screen.getAllByTitle("Drag to reorder questions");
    expect(reorderedHandles.length).toBeGreaterThan(0);

    // Test HTML5 drag and drop
    const { fireEvent } = await import("@testing-library/react");
    const cards = screen.getAllByTitle("Drag to reorder questions").map((h) => h.closest(".question-card")!);
    const dataTransfer = {
      effectAllowed: "none",
      dropEffect: "none",
      setData: vi.fn(),
      getData: vi.fn(),
    };
    fireEvent.dragStart(cards[0], { dataTransfer });
    fireEvent.dragOver(cards[1], { dataTransfer });
    fireEvent.drop(cards[1], { dataTransfer });
    fireEvent.dragEnd(cards[0]);

    expect(screen.getAllByTitle("Drag to reorder questions").length).toBe(2);
  });

  it("chapter-scoped writer sees only scoped chapters, no org-wide option, and submits that chapterId", async () => {
    vi.mocked(appShell.useStaffClaims).mockReturnValue(
      makeClaims({ "opportunities:write": ["lums"] }),
    );
    vi.mocked(platformFunctions.listChapters).mockResolvedValue({
      chapters: [
        { id: "lums", name: "Rizq LUMS", city: null, status: "active" },
        { id: "nust", name: "Rizq NUST", city: null, status: "active" },
      ],
    });
    vi.mocked(youthRepublicFunctions.createOpportunity).mockResolvedValue({ opportunityId: "opp-scoped" });
    const onCreated = vi.fn();
    const user = userEvent.setup();

    render(
      <CreateOpportunityForm
        organizationId="org-1"
        staffToken="staff-jwt"
        accessToken="platform-token"
        onCreated={onCreated}
      />,
    );

    // Chapter options load from listChapters, filtered to the write scope.
    const chapterSelect = screen.getByLabelText("Chapter");
    await user.click(chapterSelect);
    await screen.findByRole("option", { name: "Rizq LUMS" });
    expect(screen.queryByRole("option", { name: "Rizq NUST" })).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /Org-wide/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: "Rizq LUMS" }));

    await user.type(screen.getByLabelText("Name"), "LUMS Blood Drive");
    await selectCustomOption(user, "Type", "Healthcare & Emergency Relief");
    await fillStep1(user);
    await user.click(screen.getByRole("button", { name: /Proceed to Application Form Builder/i }));
    // Publishing requires at least one Step 2 question.
    await user.click(screen.getByRole("button", { name: /\+ Add Question/i }));
    await user.click(screen.getByRole("button", { name: /Preview Live Volunteer Experience/i }));
    await user.click(screen.getByRole("button", { name: "Create drive" }));

    await waitFor(() => {
      expect(youthRepublicFunctions.createOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({ name: "LUMS Blood Drive", chapterId: "lums" }),
        "staff-jwt",
      );
      expect(onCreated).toHaveBeenCalled();
    });
  });

  it("unrestricted writer sees all active chapters plus an org-wide option and submits chapterId null when org-wide", async () => {
    vi.mocked(appShell.useStaffClaims).mockReturnValue(makeClaims());
    vi.mocked(platformFunctions.listChapters).mockResolvedValue({
      chapters: [
        { id: "lums", name: "Rizq LUMS", city: null, status: "active" },
        { id: "nust", name: "Rizq NUST", city: null, status: "active" },
      ],
    });
    vi.mocked(youthRepublicFunctions.createOpportunity).mockResolvedValue({ opportunityId: "opp-open" });
    const onCreated = vi.fn();
    const user = userEvent.setup();

    render(
      <CreateOpportunityForm
        organizationId="org-1"
        staffToken="staff-jwt"
        accessToken="platform-token"
        onCreated={onCreated}
      />,
    );

    const chapterSelect = screen.getByLabelText("Chapter");
    await user.click(chapterSelect);
    await screen.findByRole("option", { name: "Rizq LUMS" });
    expect(screen.getByRole("option", { name: "Rizq NUST" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Org-wide (no chapter)" })).toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: "Org-wide (no chapter)" }));

    await user.type(screen.getByLabelText("Name"), "National Tree Plantation");
    await selectCustomOption(user, "Type", "Environment & Climate Action");
    await fillStep1(user);
    await user.click(screen.getByRole("button", { name: /Proceed to Application Form Builder/i }));
    // Publishing requires at least one Step 2 question.
    await user.click(screen.getByRole("button", { name: /\+ Add Question/i }));
    await user.click(screen.getByRole("button", { name: /Preview Live Volunteer Experience/i }));
    await user.click(screen.getByRole("button", { name: "Create drive" }));

    await waitFor(() => {
      expect(youthRepublicFunctions.createOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({ name: "National Tree Plantation", chapterId: null }),
        "staff-jwt",
      );
      expect(onCreated).toHaveBeenCalled();
    });
  });
});
