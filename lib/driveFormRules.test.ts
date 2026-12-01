import { describe, it, expect } from "vitest";
import {
  DRIVE_NAME_MAX_LENGTH,
  PROFILE_REPEAT_HINT,
  VENUE_ONLINE_HINT,
  driveDateOrderErrors,
  questionRepeatsVolunteerProfile,
  venueTypedAsOnline,
} from "./driveFormRules";

describe("drive name length", () => {
  it("matches the drive name field maximum of 80 characters", () => {
    expect(DRIVE_NAME_MAX_LENGTH).toBe(80);
  });
});

describe("venueTypedAsOnline", () => {
  it("matches online ignoring case and surrounding spaces", () => {
    expect(venueTypedAsOnline("online")).toBe(true);
    expect(venueTypedAsOnline("  ONLINE  ")).toBe(true);
    expect(venueTypedAsOnline("\tOnline\n")).toBe(true);
  });

  it("does not match a venue that merely mentions online", () => {
    expect(venueTypedAsOnline("Online Hall")).toBe(false);
    expect(venueTypedAsOnline("online.")).toBe(false);
    expect(venueTypedAsOnline("")).toBe(false);
  });
});

describe("driveDateOrderErrors", () => {
  const dates = {
    applicationOpenAt: "2026-06-01",
    applicationDeadline: "2026-06-15",
    activityStartAt: "2026-06-10",
    activityEndAt: "2026-06-30",
  };

  it("allows a deadline during the drive and equal boundary dates", () => {
    expect(driveDateOrderErrors(dates, "applicationDeadline")).toEqual({});
    expect(
      driveDateOrderErrors(
        {
          applicationOpenAt: "2026-06-01",
          applicationDeadline: "2026-06-01",
          activityStartAt: "2026-06-01",
          activityEndAt: "2026-06-01",
        },
        null,
      ),
    ).toEqual({});
  });

  it("puts an open-after-deadline break on the field the user just edited", () => {
    const broken = { ...dates, applicationOpenAt: "2026-06-20", applicationDeadline: "2026-06-15" };
    expect(driveDateOrderErrors(broken, "applicationOpenAt").applicationOpenAt).toMatch(
      /on or before the application deadline/i,
    );
    expect(driveDateOrderErrors(broken, "applicationDeadline").applicationDeadline).toMatch(
      /on or after the date applications open/i,
    );
    expect(driveDateOrderErrors(broken, "applicationOpenAt").applicationDeadline).toBeUndefined();
  });

  it("puts a start-after-end break on the edited field, and drops it when the end date is cleared", () => {
    const broken = { ...dates, activityStartAt: "2026-07-01", activityEndAt: "2026-06-30" };
    expect(driveDateOrderErrors(broken, "activityStartAt").activityStartAt).toMatch(
      /on or before the drive end/i,
    );
    expect(driveDateOrderErrors(broken, "activityEndAt").activityEndAt).toMatch(
      /on or after the drive start/i,
    );
    expect(
      driveDateOrderErrors({ ...broken, activityEndAt: "" }, "activityEndAt"),
    ).toEqual({});
  });

  it("requires the deadline to be on or before the end date, and allows a deadline after the start", () => {
    const broken = { ...dates, applicationDeadline: "2026-07-01" };
    expect(driveDateOrderErrors(broken, "applicationDeadline").applicationDeadline).toMatch(
      /on or before the drive end/i,
    );
    expect(driveDateOrderErrors(broken, "activityEndAt").activityEndAt).toMatch(
      /on or after the application deadline/i,
    );
    // Deadline after start, on the end date, is allowed.
    expect(
      driveDateOrderErrors(
        { ...dates, applicationDeadline: "2026-06-30", activityStartAt: "2026-06-10" },
        "applicationDeadline",
      ),
    ).toEqual({});
  });

  it("shows an end date that breaks both rules on the end field, then clears both when the end date is removed", () => {
    const broken = {
      applicationOpenAt: "2026-06-01",
      applicationDeadline: "2026-06-20",
      activityStartAt: "2026-06-15",
      activityEndAt: "2026-06-10",
    };
    const onEnd = driveDateOrderErrors(broken, "activityEndAt").activityEndAt ?? "";
    expect(onEnd).toMatch(/drive start/i);
    expect(onEnd).toMatch(/application deadline/i);
    expect(driveDateOrderErrors(broken, "activityEndAt").activityStartAt).toBeUndefined();
    expect(driveDateOrderErrors({ ...broken, activityEndAt: "" }, null)).toEqual({});
  });

  it("shows a loaded violation on the date that is too late before anyone edits", () => {
    const loaded = {
      applicationOpenAt: "2026-07-01",
      applicationDeadline: "2026-06-01",
      activityStartAt: "",
      activityEndAt: "",
    };
    expect(driveDateOrderErrors(loaded, null).applicationOpenAt).toMatch(
      /on or before the application deadline/i,
    );
  });
});

describe("questionRepeatsVolunteerProfile", () => {
  it("matches built-in email and phone question types", () => {
    expect(questionRepeatsVolunteerProfile({ type: "email", label: "New Question Title" })).toBe(true);
    expect(questionRepeatsVolunteerProfile({ type: "phone", label: "How can we reach you?" })).toBe(true);
  });

  it("matches obvious name, email, and phone labels", () => {
    for (const label of [
      "Name",
      "Full name",
      "Your email address",
      "E-mail",
      "Phone number",
      "Mobile",
      "WhatsApp number",
      "Contact number",
    ]) {
      expect(questionRepeatsVolunteerProfile({ type: "short_text", label })).toBe(true);
    }
  });

  it("leaves other questions, including someone else's contact, alone", () => {
    for (const label of [
      "New Question Title",
      "University / College & Degree Program",
      "Emergency contact phone",
      "Guardian name",
      "Preferred shift",
    ]) {
      expect(questionRepeatsVolunteerProfile({ type: "short_text", label })).toBe(false);
    }
    expect(questionRepeatsVolunteerProfile({ type: "phone", label: "Emergency contact phone" })).toBe(false);
  });
});

describe("chapter-lead copy", () => {
  it("guides the venue and the duplicate profile question without forbidding them", () => {
    expect(VENUE_ONLINE_HINT).toMatch(/delivery format to online/i);
    expect(VENUE_ONLINE_HINT).toMatch(/venue/i);
    expect(PROFILE_REPEAT_HINT).toMatch(/volunteer profile/i);
    expect(PROFILE_REPEAT_HINT).toMatch(/twice/i);
  });
});
