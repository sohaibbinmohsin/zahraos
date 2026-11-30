import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ViewAsMemberDialog } from "./ViewAsMemberDialog";
import type { TeamMember } from "./TeamAccessProvider";
import { startImpersonation } from "@/lib/impersonationClient";

vi.mock("@/lib/impersonationClient", () => ({
  startImpersonation: vi.fn(),
}));

const member: TeamMember = {
  id: "staff-2",
  fullName: "Amina Malik",
  email: "amina@x.org",
  status: "active",
  lastActiveLabel: "—",
  enforce2fa: true,
  expiresAt: null,
  assignments: [],
};

describe("ViewAsMemberDialog", () => {
  beforeEach(() => {
    vi.mocked(startImpersonation).mockReset();
    vi.spyOn(window, "location", "get").mockReturnValue({
      ...window.location,
      assign: vi.fn(),
    } as Location);
  });

  it("requires a reason before it starts a view-as session", async () => {
    const user = userEvent.setup();
    render(<ViewAsMemberDialog member={member} accessToken="owner-token" onClose={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "View as" }));
    expect(startImpersonation).not.toHaveBeenCalled();
    expect(screen.getByText("A reason is required.")).toBeInTheDocument();
  });

  it("starts the session with the reason and leaves the page as that user", async () => {
    const user = userEvent.setup();
    const assign = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, assign } as Location);
    vi.mocked(startImpersonation).mockResolvedValue({
      token: "view.as.token",
      impersonationId: "log-1",
      expiresAt: "2026-11-30T12:30:00.000Z",
      target: { staffId: "staff-2", fullName: "Amina Malik", email: "amina@x.org" },
    });
    render(<ViewAsMemberDialog member={member} accessToken="owner-token" onClose={vi.fn()} />);
    await user.type(screen.getByLabelText("Reason"), "  hours queue looks wrong  ");
    await user.click(screen.getByRole("button", { name: "View as" }));
    expect(startImpersonation).toHaveBeenCalledWith("owner-token", {
      targetStaffId: "staff-2",
      reason: "hours queue looks wrong",
    });
    expect(assign).toHaveBeenCalledWith("/");
  });
});
