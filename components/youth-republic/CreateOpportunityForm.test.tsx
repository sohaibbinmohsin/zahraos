import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { CreateOpportunityForm } from "./CreateOpportunityForm";
import { DRIVE_NAME_MAX_LENGTH } from "@/lib/driveFormRules";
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
  const cityInput = screen.queryByLabelText("Cities");
  if (cityInput && !screen.queryByRole("button", { name: "Remove Karachi" })) {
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
    await user.click(screen.getByRole("button", { name: "Publish" }));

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
    expect(screen.queryByRole("button", { name: "Publish" })).not.toBeInTheDocument();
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
    expect(DRIVE_NAME_MAX_LENGTH).toBe(80);
    expect(nameInput).toHaveAttribute("maxLength", String(DRIVE_NAME_MAX_LENGTH));
    expect(screen.getByText(`0/${DRIVE_NAME_MAX_LENGTH}`)).toBeInTheDocument();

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
    const cityInput = screen.getByLabelText("Cities");
    expect(cityInput).toBeInTheDocument();
    expect(screen.getByLabelText(/Venue/i)).toBeInTheDocument();

    // Type to filter cities, then add a second city. The search box clears
    // after each pick and the chosen cities stay as chips.
    await user.type(cityInput, "Laho");
    expect(screen.getByRole("option", { name: /Lahore/i })).toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: /Lahore/i }));
    const lahoreChip = screen.getByRole("button", { name: "Remove Lahore" });
    expect(lahoreChip.closest(".city-chips")).not.toBeNull();
    expect(cityInput.compareDocumentPosition(lahoreChip) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    const coverHint = screen.getByText(/appears on the drive card/i);
    expect(lahoreChip.compareDocumentPosition(coverHint) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(cityInput).toHaveValue("");

    await user.type(cityInput, "Kara");
    await user.click(await screen.findByRole("option", { name: /^Karachi/ }));
    expect(screen.getByRole("button", { name: "Remove Karachi" })).toBeInTheDocument();

    // Switch to Virtual / Online Volunteer Role
    await selectCustomOption(user, "Delivery Format", "Virtual / Online Volunteer Role");
    expect(screen.queryByLabelText("Cities")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Venue/i)).not.toBeInTheDocument();

    // Switch back to onsite
    await selectCustomOption(user, "Delivery Format", "On-Site (Physical Venue)");
    expect(screen.getByLabelText("Cities")).toBeInTheDocument();
    expect(screen.getByLabelText(/Venue/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove Lahore" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove Karachi" })).toBeInTheDocument();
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

  it("single-chapter scoped lead is locked to their own chapter and submits that chapterId", async () => {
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

    const chapterSelect = screen.getByLabelText("Chapter");
    await waitFor(() => expect(chapterSelect).toHaveTextContent("Rizq LUMS"));
    expect(chapterSelect).toBeDisabled();
    expect(screen.getByText(/Locked to your assigned chapter/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText("Name"), "LUMS Blood Drive");
    await selectCustomOption(user, "Type", "Healthcare & Emergency Relief");
    await fillStep1(user);
    await user.click(screen.getByRole("button", { name: /Proceed to Application Form Builder/i }));
    await user.click(screen.getByRole("button", { name: /\+ Add Question/i }));
    await user.click(screen.getByRole("button", { name: /Preview Live Volunteer Experience/i }));
    await user.click(screen.getByRole("button", { name: "Publish" }));

    await waitFor(() => {
      expect(youthRepublicFunctions.createOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({ name: "LUMS Blood Drive", chapterId: "lums" }),
        "staff-jwt",
      );
      expect(onCreated).toHaveBeenCalled();
    });
  });

  it("multi-chapter scoped city lead sees only their assigned chapters and no org-wide option", async () => {
    vi.mocked(appShell.useStaffClaims).mockReturnValue(
      makeClaims({ "opportunities:write": ["lums", "ivy"] }),
    );
    vi.mocked(platformFunctions.listChapters).mockResolvedValue({
      chapters: [
        { id: "lums", name: "Rizq LUMS", city: "Lahore", status: "active" },
        { id: "ivy", name: "Rizq IVY Chapter", city: "Lahore", status: "active" },
        { id: "nust", name: "Rizq NUST", city: "Islamabad", status: "active" },
      ],
    });
    vi.mocked(youthRepublicFunctions.createOpportunity).mockResolvedValue({ opportunityId: "opp-city" });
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
    await waitFor(() => expect(chapterSelect).toHaveTextContent("Rizq LUMS"));
    expect(chapterSelect).toBeEnabled();
    await user.click(chapterSelect);
    expect(await screen.findByRole("option", { name: "Rizq LUMS" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Rizq IVY Chapter" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Rizq NUST" })).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /Org-wide/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: "Rizq IVY Chapter" }));

    await user.type(screen.getByLabelText("Name"), "IVY Kickoff");
    await user.click(screen.getByRole("button", { name: "Save draft" }));

    await waitFor(() => {
      expect(youthRepublicFunctions.createOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({ name: "IVY Kickoff", chapterId: "ivy", statusOverride: "draft" }),
        "staff-jwt",
      );
      expect(onCreated).toHaveBeenCalled();
    });
  });

  it("prevents duplicate drive creation when clicking Save draft rapidly multiple times", async () => {
    let resolveCreate!: (val: { opportunityId: string }) => void;
    vi.mocked(youthRepublicFunctions.createOpportunity).mockImplementation(
      () => new Promise((resolve) => { resolveCreate = resolve; }),
    );
    const onCreated = vi.fn();
    const user = userEvent.setup();

    render(<CreateOpportunityForm organizationId="org-1" staffToken="staff-jwt" accessToken={null} onCreated={onCreated} />);

    await user.type(screen.getByLabelText("Name"), "Kickoff Session");
    const { fireEvent } = await import("@testing-library/react");
    const saveBtn = screen.getByRole("button", { name: "Save draft" });
    // Fire multiple synchronous clicks before the first request resolves.
    fireEvent.click(saveBtn);
    fireEvent.click(saveBtn);
    fireEvent.click(saveBtn);
    fireEvent.click(saveBtn);

    expect(youthRepublicFunctions.createOpportunity).toHaveBeenCalledTimes(1);
    resolveCreate({ opportunityId: "opp-once" });
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
  });

  it("creates a drive with a cover image atomically without a follow-up updateOpportunity call", async () => {
    vi.mocked(youthRepublicFunctions.createOpportunity).mockResolvedValue({ opportunityId: "opp-with-cover" });
    const onCreated = vi.fn();
    const user = userEvent.setup();

    render(
      <CreateOpportunityForm
        organizationId="org-1"
        staffToken="staff-jwt"
        accessToken={null}
        onCreated={onCreated}
        initialOpportunity={{
          name: "Cover Draft",
          type: "community",
          coverImageUrl: "https://yr-assets.themohsinproject.org/opportunity_covers/s1/pic.webp",
        }}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Save draft" }));

    await waitFor(() => {
      expect(youthRepublicFunctions.createOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Cover Draft",
          coverImageUrl: "https://yr-assets.themohsinproject.org/opportunity_covers/s1/pic.webp",
          statusOverride: "draft",
        }),
        "staff-jwt",
      );
      expect(onCreated).toHaveBeenCalledTimes(1);
    });
    expect(youthRepublicFunctions.updateOpportunity).not.toHaveBeenCalled();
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
    await user.click(screen.getByRole("button", { name: "Publish" }));

    await waitFor(() => {
      expect(youthRepublicFunctions.createOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({ name: "National Tree Plantation", chapterId: null }),
        "staff-jwt",
      );
      expect(onCreated).toHaveBeenCalled();
    });
  });

  it("saves every selected city, joined with commas", async () => {
    vi.mocked(youthRepublicFunctions.createOpportunity).mockResolvedValue({ opportunityId: "opp-cities" });
    const user = userEvent.setup();
    render(<CreateOpportunityForm organizationId="org-1" staffToken="staff-jwt" accessToken={null} onCreated={vi.fn()} />);

    await user.type(screen.getByLabelText("Name"), "Ramazan Dastarkhawan");
    const cityInput = screen.getByLabelText("Cities");
    await user.type(cityInput, "Laho");
    await user.click(await screen.findByRole("option", { name: /^Lahore/ }));
    await user.type(cityInput, "Kara");
    await user.click(await screen.findByRole("option", { name: /^Karachi/ }));
    await user.type(cityInput, "Islam");
    await user.click(await screen.findByRole("option", { name: /^Islamabad/ }));
    await user.click(screen.getByRole("button", { name: "Save draft" }));

    await waitFor(() => {
      expect(youthRepublicFunctions.createOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Ramazan Dastarkhawan",
          city: "Lahore, Karachi, Islamabad",
          location: "Lahore, Karachi, Islamabad",
        }),
        "staff-jwt",
      );
    });
  });

  it("hints to set the delivery format when the venue is online, and still saves the typed text", async () => {
    vi.mocked(youthRepublicFunctions.createOpportunity).mockResolvedValue({ opportunityId: "opp-online-venue" });
    const user = userEvent.setup();
    render(<CreateOpportunityForm organizationId="org-1" staffToken="staff-jwt" accessToken={null} onCreated={vi.fn()} />);

    const venue = screen.getByLabelText(/Venue/i);
    await user.type(venue, "  OnLiNe  ");
    expect(venue).toHaveValue("  OnLiNe  ");
    expect(screen.getByText(/set the delivery format to online/i)).toBeInTheDocument();
    expect(venue.closest(".form-group")).toHaveTextContent(/instead of typing it in the venue/i);

    await user.clear(venue);
    await user.type(venue, "Online Hall");
    expect(screen.queryByText(/set the delivery format to online/i)).not.toBeInTheDocument();

    await user.clear(venue);
    await user.type(venue, "online");
    await user.type(screen.getByLabelText("Name"), "Venue Online Drive");
    await user.click(screen.getByRole("button", { name: "Save draft" }));

    await waitFor(() => {
      expect(youthRepublicFunctions.createOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Venue Online Drive", venue: "online" }),
        "staff-jwt",
      );
    });
    expect(screen.getByLabelText(/Venue/i)).toHaveValue("online");
  });

  it("shows a date-order message on the field that breaks the rule and refuses to save", async () => {
    vi.mocked(youthRepublicFunctions.createOpportunity).mockResolvedValue({ opportunityId: "opp-dates" });
    const user = userEvent.setup();
    render(<CreateOpportunityForm organizationId="org-1" staffToken="staff-jwt" accessToken={null} onCreated={vi.fn()} />);

    await fillStep1(user);
    expect(screen.queryByText(/on or before the application deadline/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/on or before the drive end/i)).not.toBeInTheDocument();

    const open = screen.getByLabelText("Applications Open");
    const deadline = screen.getByLabelText("Application Deadline");
    const start = screen.getByLabelText("Drive Start Date");
    const end = screen.getByLabelText(/Drive End Date/i);

    await user.clear(deadline);
    await user.type(deadline, "2026-05-01");
    expect(deadline.closest(".form-group")).toHaveTextContent(/on or after the date applications open/i);
    expect(open.closest(".form-group")).not.toHaveTextContent(/on or before the application deadline/i);

    await user.click(screen.getByRole("button", { name: "Save draft" }));
    expect(youthRepublicFunctions.createOpportunity).not.toHaveBeenCalled();

    await user.clear(deadline);
    await user.type(deadline, "2026-06-01");
    await user.clear(open);
    await user.type(open, "2026-06-20");
    expect(open.closest(".form-group")).toHaveTextContent(/on or before the application deadline/i);
    expect(deadline.closest(".form-group")).not.toHaveTextContent(/on or after the date applications open/i);

    await user.clear(open);
    await user.type(open, "2026-06-01");
    await user.clear(start);
    await user.type(start, "2026-07-01");
    expect(start.closest(".form-group")).toHaveTextContent(/on or before the drive end/i);

    await user.clear(start);
    await user.type(start, "2026-06-01");
    await user.clear(deadline);
    await user.type(deadline, "2026-06-20");
    expect(deadline.closest(".form-group")).toHaveTextContent(/on or before the drive end/i);
    // A deadline after the drive has started is allowed once it is still on or before the end.
    await user.clear(end);
    await user.type(end, "2026-06-30");
    expect(deadline.closest(".form-group")).not.toHaveTextContent(/on or before the drive end/i);
    expect(start.closest(".form-group")).not.toHaveTextContent(/on or before the drive end/i);

    // Move the start into the drive, then pull the end forward so this one edit breaks both end-date rules.
    await user.clear(start);
    await user.type(start, "2026-06-15");
    await user.clear(end);
    await user.type(end, "2026-06-10");
    expect(end.closest(".form-group")?.textContent ?? "").toMatch(/on or after the drive start/i);
    expect(end.closest(".form-group")?.textContent ?? "").toMatch(/on or after the application deadline/i);

    await user.clear(end);
    expect(screen.queryByText(/on or after the drive start/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/on or after the application deadline/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/on or before the drive end/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => {
      expect(youthRepublicFunctions.createOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({
          applicationOpenAt: expect.any(String),
          applicationDeadline: expect.any(String),
          activityStartAt: expect.any(String),
          activityEndAt: null,
        }),
        "staff-jwt",
      );
    });
  }, 20000);

  it("blocks an update while loaded dates are out of order", async () => {
    vi.mocked(youthRepublicFunctions.updateOpportunity).mockResolvedValue({ opportunityId: "opp-live" });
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
          applicationOpenAt: "2026-07-01T00:00:00.000Z",
          applicationDeadline: "2026-06-01T00:00:00.000Z",
        }}
      />,
    );

    expect(screen.getByLabelText("Applications Open").closest(".form-group")).toHaveTextContent(
      /on or before the application deadline/i,
    );
    await user.click(screen.getByRole("button", { name: "Update changes" }));
    expect(youthRepublicFunctions.updateOpportunity).not.toHaveBeenCalled();
  });

  it("warns when an application question collects name, email, or phone, and keeps the question", async () => {
    vi.mocked(youthRepublicFunctions.createOpportunity).mockResolvedValue({ opportunityId: "opp-q" });
    const user = userEvent.setup();
    render(<CreateOpportunityForm organizationId="org-1" staffToken="staff-jwt" accessToken={null} onCreated={vi.fn()} />);

    await fillStep1(user);
    await user.click(screen.getByRole("button", { name: /Proceed to Application Form Builder/i }));
    await user.click(screen.getByRole("button", { name: /\+ Add Question/i }));

    const label = screen.getByPlaceholderText("Question text / prompt");
    expect(screen.queryByText(/volunteer profile/i)).not.toBeInTheDocument();

    await selectCustomOption(user, "Question 1 type", "Email");
    expect(screen.getByText(/already collects this on the volunteer profile/i)).toBeInTheDocument();
    expect(label).toHaveValue("New Question Title");

    await selectCustomOption(user, "Question 1 type", "Short Answer");
    expect(screen.queryByText(/volunteer profile/i)).not.toBeInTheDocument();

    await user.clear(label);
    await user.type(label, "Full name");
    expect(screen.getByText(/should not be asked twice/i)).toBeInTheDocument();
    expect(label).toHaveValue("Full name");

    await user.clear(label);
    await user.type(label, "Emergency contact phone");
    expect(screen.queryByText(/volunteer profile/i)).not.toBeInTheDocument();

    await user.clear(label);
    await user.type(label, "Phone number");
    expect(label.closest(".question-card")).toHaveTextContent(/volunteer profile/i);

    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => {
      expect(youthRepublicFunctions.createOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({
          applicationForm: expect.objectContaining({
            fields: [expect.objectContaining({ label: "Phone number", type: "short_text" })],
          }),
        }),
        "staff-jwt",
      );
    });
  }, 20000);

  it("includes statusOverride: open when Publish is clicked on a pending_approval drive with canPublishDrivesDirectly", async () => {
    vi.mocked(youthRepublicFunctions.updateOpportunity).mockResolvedValue({ opportunityId: "opp-pend" });
    const onCreated = vi.fn();
    const user = userEvent.setup();

    render(
      <CreateOpportunityForm
        organizationId="org-1"
        staffToken="staff-jwt"
        accessToken={null}
        canPublishDrivesDirectly={true}
        onCreated={onCreated}
        initialOpportunity={{
          id: "opp-pend",
          name: "Pending Drive",
          type: "community",
          city: "Karachi",
          description: "Summary",
          about: "Details",
          duties: ["Pack"],
          eligibility: ["18+"],
          whatToBring: ["CNIC"],
          applicationOpenAt: "2026-06-01T00:00:00.000Z",
          applicationDeadline: "2026-06-05T00:00:00.000Z",
          activityStartAt: "2026-06-10T00:00:00.000Z",
          computedStatus: "pending_approval",
          applicationForm: {
            version: 1,
            fields: [{ id: "q1", type: "short_text", label: "Why?", required: true }],
          },
        }}
      />,
    );

    await user.click(screen.getByRole("button", { name: /Proceed to Application Form Builder/i }));
    await user.click(screen.getByRole("button", { name: /Preview Live Volunteer Experience/i }));
    await user.click(screen.getByRole("button", { name: "Publish" }));

    await waitFor(() => {
      expect(youthRepublicFunctions.updateOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({
          opportunityId: "opp-pend",
          statusOverride: "open",
        }),
        "staff-jwt",
      );
      expect(onCreated).toHaveBeenCalled();
    });
  });

  it("includes statusOverride: draft when Save draft is clicked on a pending_approval or rejected drive", async () => {
    vi.mocked(youthRepublicFunctions.updateOpportunity).mockResolvedValue({ opportunityId: "opp-1" });
    const onCreated = vi.fn();
    const user = userEvent.setup();

    const { unmount } = render(
      <CreateOpportunityForm
        organizationId="org-1"
        staffToken="staff-jwt"
        accessToken={null}
        onCreated={onCreated}
        initialOpportunity={{
          id: "opp-pend",
          name: "Pending Drive",
          type: "community",
          computedStatus: "pending_approval",
        }}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => {
      expect(youthRepublicFunctions.updateOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({
          opportunityId: "opp-pend",
          statusOverride: "draft",
        }),
        "staff-jwt",
      );
    });
    unmount();

    vi.mocked(youthRepublicFunctions.updateOpportunity).mockClear();

    render(
      <CreateOpportunityForm
        organizationId="org-1"
        staffToken="staff-jwt"
        accessToken={null}
        onCreated={onCreated}
        initialOpportunity={{
          id: "opp-rej",
          name: "Rejected Drive",
          type: "community",
          computedStatus: "rejected",
        }}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => {
      expect(youthRepublicFunctions.updateOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({
          opportunityId: "opp-rej",
          statusOverride: "draft",
        }),
        "staff-jwt",
      );
    });
  });

  it("defaults a new deadline to 11:59 PM PKT and saves that instant", async () => {
    vi.mocked(youthRepublicFunctions.createOpportunity).mockResolvedValue({ opportunityId: "opp-pkt" });
    const user = userEvent.setup();
    render(<CreateOpportunityForm organizationId="org-1" staffToken="staff-jwt" accessToken={null} onCreated={vi.fn()} />);

    expect(screen.getByLabelText("Deadline time")).toHaveValue("23:59");
    expect(screen.getAllByText(/Pakistan time \(PKT, UTC\+5\)/).length).toBeGreaterThan(0);
    expect(screen.getAllByText("PKT").length).toBeGreaterThan(0);

    await user.type(screen.getByLabelText("Name"), "Soulfest Stall");
    await user.type(screen.getByLabelText("Application Deadline"), "2026-12-14");
    expect(screen.getByText("Closes 14 Dec 2026, 11:59 PM PKT.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => {
      expect(youthRepublicFunctions.createOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({ applicationDeadline: "2026-12-14T18:59:00.000Z" }),
        "staff-jwt",
      );
    });
  });

  it("saves a chosen deadline time as Pakistan time", async () => {
    vi.mocked(youthRepublicFunctions.createOpportunity).mockResolvedValue({ opportunityId: "opp-pkt-time" });
    const user = userEvent.setup();
    render(<CreateOpportunityForm organizationId="org-1" staffToken="staff-jwt" accessToken={null} onCreated={vi.fn()} />);

    await user.type(screen.getByLabelText("Name"), "Morning Close");
    await user.type(screen.getByLabelText("Application Deadline"), "2026-12-14");
    fireEvent.change(screen.getByLabelText("Deadline time"), { target: { value: "09:30" } });
    expect(screen.getByText("Closes 14 Dec 2026, 9:30 AM PKT.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => {
      expect(youthRepublicFunctions.createOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({ applicationDeadline: "2026-12-14T04:30:00.000Z" }),
        "staff-jwt",
      );
    });
  });

  it("shows a stored deadline in PKT when editing, including a midnight UTC value", async () => {
    vi.mocked(youthRepublicFunctions.updateOpportunity).mockResolvedValue({ opportunityId: "opp-edit" });
    const user = userEvent.setup();
    const { unmount } = render(
      <CreateOpportunityForm
        organizationId="org-1"
        staffToken="staff-jwt"
        accessToken={null}
        onCreated={vi.fn()}
        initialOpportunity={{
          id: "opp-edit",
          name: "End of day",
          type: "community",
          computedStatus: "open",
          applicationDeadline: "2026-12-14T18:59:00.000Z",
        }}
      />,
    );

    expect(screen.getByLabelText("Application Deadline")).toHaveValue("2026-12-14");
    expect(screen.getByLabelText("Deadline time")).toHaveValue("23:59");
    expect(screen.getByText("Closes 14 Dec 2026, 11:59 PM PKT.")).toBeInTheDocument();
    unmount();

    render(
      <CreateOpportunityForm
        organizationId="org-1"
        staffToken="staff-jwt"
        accessToken={null}
        onCreated={vi.fn()}
        initialOpportunity={{
          id: "opp-utc",
          name: "Midnight UTC",
          type: "community",
          computedStatus: "open",
          applicationDeadline: "2026-12-14T00:00:00.000Z",
        }}
      />,
    );

    expect(screen.getByLabelText("Application Deadline")).toHaveValue("2026-12-14");
    expect(screen.getByLabelText("Deadline time")).toHaveValue("05:00");
    expect(screen.getByText("Closes 14 Dec 2026, 5:00 AM PKT.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Update changes" }));
    await waitFor(() => {
      expect(youthRepublicFunctions.updateOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({ applicationDeadline: "2026-12-14T00:00:00.000Z" }),
        "staff-jwt",
      );
    });
  });

  it("shows the PKT deadline on the volunteer preview", async () => {
    const user = userEvent.setup();
    render(<CreateOpportunityForm organizationId="org-1" staffToken="staff-jwt" accessToken={null} onCreated={vi.fn()} />);
    await fillStep1(user);
    await user.click(screen.getByRole("button", { name: /Proceed to Application Form Builder/i }));
    await user.click(screen.getByRole("button", { name: /Preview Live Volunteer Experience/i }));
    expect(screen.getAllByText("1 Jun 2026, 11:59 PM PKT").length).toBeGreaterThan(0);
    expect(screen.getByText(/1 Jun 2026, 12:00 AM PKT/)).toBeInTheDocument();
  });

  it("defaults open and start to 12:00 AM PKT and end to 11:59 PM, and omits the end time until a date is set", async () => {
    vi.mocked(youthRepublicFunctions.createOpportunity).mockResolvedValue({ opportunityId: "opp-dates" });
    const user = userEvent.setup();
    render(<CreateOpportunityForm organizationId="org-1" staffToken="staff-jwt" accessToken={null} onCreated={vi.fn()} />);

    expect(screen.getByLabelText("Applications open time")).toHaveValue("00:00");
    expect(screen.getByLabelText("Drive start time")).toHaveValue("00:00");
    expect(screen.queryByLabelText("Drive end time")).not.toBeInTheDocument();
    expect(screen.getAllByText("PKT")).toHaveLength(3);

    await user.type(screen.getByLabelText("Applications Open"), "2026-12-06");
    await user.type(screen.getByLabelText("Drive Start Date"), "2026-12-06");
    expect(screen.getByText("Opens 6 Dec 2026, 12:00 AM PKT.")).toBeInTheDocument();
    expect(screen.getByText("Starts 6 Dec 2026, 12:00 AM PKT.")).toBeInTheDocument();

    const end = screen.getByLabelText(/Drive End Date/i);
    await user.type(end, "2026-12-06");
    expect(screen.getByLabelText("Drive end time")).toHaveValue("23:59");
    expect(screen.getByText("Ends 6 Dec 2026, 11:59 PM PKT.")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Applications open time"), { target: { value: "09:15" } });
    expect(screen.getByText("Opens 6 Dec 2026, 9:15 AM PKT.")).toBeInTheDocument();

    await user.clear(end);
    expect(screen.queryByLabelText("Drive end time")).not.toBeInTheDocument();
    expect(screen.getAllByText(/Defaults to 11:59 PM/).length).toBeGreaterThan(0);

    await user.type(screen.getByLabelText("Name"), "Dated Drive");
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => {
      expect(youthRepublicFunctions.createOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({
          applicationOpenAt: "2026-12-06T04:15:00.000Z",
          activityStartAt: "2026-12-05T19:00:00.000Z",
          activityEndAt: null,
        }),
        "staff-jwt",
      );
    });
  });

  it("shows stored open, start, and end times in PKT when editing and saves them unchanged", async () => {
    vi.mocked(youthRepublicFunctions.updateOpportunity).mockResolvedValue({ opportunityId: "opp-times" });
    const user = userEvent.setup();
    render(
      <CreateOpportunityForm
        organizationId="org-1"
        staffToken="staff-jwt"
        accessToken={null}
        onCreated={vi.fn()}
        initialOpportunity={{
          id: "opp-times",
          name: "Stored times",
          type: "community",
          computedStatus: "open",
          applicationOpenAt: "2026-12-05T19:00:00.000Z",
          activityStartAt: "2026-12-14T00:00:00.000Z",
          activityEndAt: "2026-12-20T18:59:00.000Z",
        }}
      />,
    );

    expect(screen.getByLabelText("Applications Open")).toHaveValue("2026-12-06");
    expect(screen.getByLabelText("Applications open time")).toHaveValue("00:00");
    expect(screen.getByText("Opens 6 Dec 2026, 12:00 AM PKT.")).toBeInTheDocument();
    expect(screen.getByLabelText("Drive Start Date")).toHaveValue("2026-12-14");
    expect(screen.getByLabelText("Drive start time")).toHaveValue("05:00");
    expect(screen.getByText("Starts 14 Dec 2026, 5:00 AM PKT.")).toBeInTheDocument();
    expect(screen.getByLabelText(/Drive End Date/i)).toHaveValue("2026-12-20");
    expect(screen.getByLabelText("Drive end time")).toHaveValue("23:59");
    expect(screen.getByText("Ends 20 Dec 2026, 11:59 PM PKT.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Update changes" }));
    await waitFor(() => {
      expect(youthRepublicFunctions.updateOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({
          applicationOpenAt: "2026-12-05T19:00:00.000Z",
          activityStartAt: "2026-12-14T00:00:00.000Z",
          activityEndAt: "2026-12-20T18:59:00.000Z",
        }),
        "staff-jwt",
      );
    });
  });
});
