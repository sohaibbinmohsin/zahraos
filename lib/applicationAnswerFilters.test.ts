import { describe, expect, it } from "vitest";
import type { FieldDef } from "./forms";
import {
  activeChoiceFilters,
  applicationMatchesChoiceFilters,
  filterableChoiceFields,
} from "./applicationAnswerFilters";

const fields: FieldDef[] = [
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
    ],
  },
  { id: "consent", type: "checkbox", label: "I agree", required: true },
  { id: "cv", type: "file", label: "Upload your CV" },
  { id: "empty_radio", type: "radio", label: "No options", options: [] },
];

describe("filterableChoiceFields", () => {
  it("keeps single-choice radios and multiple-choice checkboxes, in form order", () => {
    expect(filterableChoiceFields(fields).map((field) => field.id)).toEqual(["shift", "days"]);
  });

  it("returns nothing when the form has no choice questions", () => {
    expect(filterableChoiceFields([
      { id: "why", type: "short_text", label: "Why?" },
      { id: "consent", type: "checkbox", label: "I agree", required: true },
    ])).toEqual([]);
    expect(filterableChoiceFields(null)).toEqual([]);
  });
});

describe("applicationMatchesChoiceFilters", () => {
  const shift = { fieldId: "shift", type: "radio" as const, selected: ["evening"] };
  const days = { fieldId: "days", type: "multiselect" as const, selected: ["sat", "sun"] };

  it("matches everyone when nothing is selected", () => {
    expect(applicationMatchesChoiceFilters({ shift: "morning" }, [])).toBe(true);
    expect(applicationMatchesChoiceFilters(null, [])).toBe(true);
  });

  it("matches a single-choice answer only when it is the selected option", () => {
    expect(applicationMatchesChoiceFilters({ shift: "evening" }, [shift])).toBe(true);
    expect(applicationMatchesChoiceFilters({ shift: ["evening"] }, [shift])).toBe(true);
    expect(applicationMatchesChoiceFilters({ shift: "morning" }, [shift])).toBe(false);
    expect(applicationMatchesChoiceFilters({}, [shift])).toBe(false);
  });

  it("matches a multiple-choice answer when any ticked option was selected", () => {
    expect(applicationMatchesChoiceFilters({ days: ["fri", "sat"] }, [days])).toBe(true);
    expect(applicationMatchesChoiceFilters({ days: ["sun"] }, [days])).toBe(true);
    expect(applicationMatchesChoiceFilters({ days: "sat" }, [days])).toBe(true);
    expect(applicationMatchesChoiceFilters({ days: ["fri"] }, [days])).toBe(false);
    expect(applicationMatchesChoiceFilters({ days: [] }, [days])).toBe(false);
  });

  it("requires every active question to match", () => {
    const answers = { shift: "evening", days: ["fri"] };
    expect(applicationMatchesChoiceFilters(answers, [shift, days])).toBe(false);
    expect(applicationMatchesChoiceFilters(
      { shift: "evening", days: ["sat"] },
      [shift, days],
    )).toBe(true);
  });

  it("drops empty selections and options that are not on the question", () => {
    expect(activeChoiceFilters(fields, { shift: [], days: ["sat", "nope"], role: ["lead"] })).toEqual([
      { fieldId: "days", type: "multiselect", selected: ["sat"] },
    ]);
    expect(activeChoiceFilters(fields, { shift: ["evening", "morning"] })).toEqual([
      { fieldId: "shift", type: "radio", selected: ["evening"] },
    ]);
  });
});
