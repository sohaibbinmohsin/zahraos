import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { AdjustHoursDrawer } from "./AdjustHoursDrawer";
import * as yr from "@/lib/youthRepublicFunctions";

vi.mock("@/lib/youthRepublicFunctions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/youthRepublicFunctions")>();
  return {
    ...actual,
    getVolunteerDetail: vi.fn(),
    getAttachment: vi.fn(),
  };
});

const pendingRow: yr.ActivityListRow = {
  id: "act-pending",
  volunteerId: "vol-1",
  volunteerCode: "YR-2026-000802",
  volunteerName: "Moeeda Hussain",
  volunteerEmail: "moeeda@example.com",
  volunteerPhone: "03024867669",
  volunteerCity: "Lahore",
  volunteerProvince: "Punjab",
  volunteerInstitution: "LUMS",
  volunteerStatus: "active",
  dob: "2004-03-10",
  opportunityName: "Cloth Drive 2026",
  activityType: "drive",
  role: "Volunteer",
  activityDate: "2026-12-10",
  hoursSubmitted: 4,
  hoursVerified: null,
  verificationStatus: "recorded",
  adminNotes: null,
};

describe("AdjustHoursDrawer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(yr.getVolunteerDetail).mockResolvedValue({
      id: "vol-1",
      volunteerCode: "YR-2026-000802",
      fullName: "Moeeda Hussain",
      email: "moeeda@example.com",
      phone: "03024867669",
      city: "Lahore",
      province: "Punjab",
      institution: "LUMS",
      institutionBranch: null,
      status: "active",
      applications: [],
      participations: [],
      activity: [
        {
          id: "act-dup",
          role: "Volunteer",
          activityDate: "2026-12-10",
          hoursSubmitted: 4,
          hoursVerified: 4,
          verificationStatus: "verified",
          adminNotes: null,
          note: null,
          adjusted: false,
          photoAttachmentIds: [],
          opportunityName: "Cloth Drive 2026",
        },
        {
          id: "act-other",
          role: "Volunteer",
          activityDate: "2026-11-01",
          hoursSubmitted: 3,
          hoursVerified: 3,
          verificationStatus: "verified",
          adminNotes: null,
          note: null,
          adjusted: false,
          photoAttachmentIds: [],
          opportunityName: "Food Drive",
        },
      ],
    });
  });

  it("lists verified hours and highlights shifts on the same drive or date", async () => {
    render(
      <AdjustHoursDrawer
        activityRow={pendingRow}
        isOpen
        onClose={() => {}}
        onSave={async () => {}}
        organizationId="org-1"
        staffToken="staff-jwt"
      />,
    );

    await waitFor(() => {
      expect(yr.getVolunteerDetail).toHaveBeenCalledWith(
        { organizationId: "org-1", volunteerId: "vol-1" },
        "staff-jwt",
      );
    });

    expect(await screen.findByText("Previously Verified Hours (2)")).toBeInTheDocument();
    expect(screen.getByText(/1 verified shift\(s\) match this drive or date/i)).toBeInTheDocument();
    expect(screen.getByText("Same Drive")).toBeInTheDocument();
    expect(screen.getByText("Same Date")).toBeInTheDocument();
    expect(screen.getByText("Food Drive")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Same Drive\/Date \(1\)/i }));
    expect(screen.queryByText("Food Drive")).not.toBeInTheDocument();
    expect(screen.getAllByText("4.0 hrs").length).toBeGreaterThanOrEqual(1);
  });
});
