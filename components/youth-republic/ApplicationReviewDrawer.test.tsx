import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { ApplicationReviewDrawer } from "./ApplicationReviewDrawer";
import * as yr from "@/lib/youthRepublicFunctions";

vi.mock("@/lib/youthRepublicFunctions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/youthRepublicFunctions")>();
  return {
    ...actual,
    getAttachment: vi.fn(),
    getVolunteerDetail: vi.fn(),
  };
});

const baseApplication: yr.ApplicationListRow = {
  id: "app-1",
  volunteerId: "vol-1",
  volunteerCode: "YR-2026-000802",
  volunteerName: "Moeeda Hussain",
  opportunityId: "opp-1",
  opportunityName: "Cloth Drive 2026",
  status: "pending_review",
  appliedAt: "2026-12-11T08:34:00Z",
  applicantName: "Moeeda Hussain",
  applicantEmail: "moeeda@example.com",
  applicantPhone: "03024867669",
  volunteerStatus: "active",
  idDocType: "cnic",
  idDocNumber: "35202-1234567-1",
  dob: "2004-03-10",
  volunteerCity: "Lahore",
  volunteerProvince: "Punjab",
  volunteerInstitution: "LUMS",
  chapterName: "Rizq Lahore Chapter",
  answers: { pic: "att-pic-1" },
  formSnapshot: {
    fields: [{ id: "pic", type: "file", label: "Attach your picture" }],
  },
  attachmentIdsByField: { pic: ["att-pic-1"] },
};

describe("ApplicationReviewDrawer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(yr.getAttachment).mockResolvedValue({ url: "https://cdn.example.com/pic.png" });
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
      applications: [
        {
          id: "app-1",
          status: "pending_review",
          opportunityName: "Cloth Drive 2026",
          appliedAt: "2026-12-11T08:34:00Z",
          answers: {},
          formSnapshot: null,
        },
        {
          id: "app-old",
          status: "selected",
          opportunityName: "Ramadan Dastarkhwan 2025",
          appliedAt: "2025-03-01T10:00:00Z",
          answers: {},
          formSnapshot: null,
        },
      ],
      participations: [{ id: "part-1", status: "completed", opportunityName: "Ramadan Dastarkhwan 2025" }],
      activity: [
        {
          id: "act-1",
          role: "Lead",
          activityDate: "2025-03-10",
          hoursSubmitted: 6,
          hoursVerified: 6,
          verificationStatus: "verified",
          adminNotes: null,
          note: null,
          adjusted: false,
          photoAttachmentIds: [],
          opportunityName: "Ramadan Dastarkhwan 2025",
        },
      ],
    });
  });

  it("fetches signed URLs for form attachments and opens lightbox + Open Attachment link", async () => {
    render(
      <ApplicationReviewDrawer
        application={baseApplication}
        isOpen
        onClose={() => {}}
        onDecide={async () => {}}
        organizationId="org-1"
        staffToken="staff-jwt"
      />,
    );

    await waitFor(() => {
      expect(yr.getAttachment).toHaveBeenCalledWith({ attachmentId: "att-pic-1" }, "staff-jwt");
    });

    const openLink = await screen.findByRole("link", { name: /Open Attachment/i });
    expect(openLink).toHaveAttribute("href", "https://cdn.example.com/pic.png");
    expect(openLink).toHaveAttribute("target", "_blank");

    fireEvent.click(screen.getByRole("button", { name: /Preview Attach your picture 1/i }));
    expect(screen.getByRole("dialog", { name: "Attachment preview" })).toBeInTheDocument();
  });

  it("shows prior engagement stats, past applications, and shift logs on the Prior Engagement tab", async () => {
    render(
      <ApplicationReviewDrawer
        application={baseApplication}
        isOpen
        onClose={() => {}}
        onDecide={async () => {}}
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

    fireEvent.click(screen.getByRole("tab", { name: /Prior Engagement/i }));

    expect((await screen.findAllByText("6 hrs")).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Past Applications (1)")).toBeInTheDocument();
    expect(screen.getAllByText("Ramadan Dastarkhwan 2025").length).toBeGreaterThanOrEqual(1);
  });
});
