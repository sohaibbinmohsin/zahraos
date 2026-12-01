import type { FieldDef } from "./forms";

export type FilterableChoiceType = "radio" | "multiselect";

export interface ChoiceFilter {
  fieldId: string;
  type: FilterableChoiceType;
  selected: string[];
}

/** Field id → selected option values. A radio question stores one value. */
export type ChoiceFilterSelection = Record<string, string[]>;

/**
 * Questions the applications filter can use.
 * Single choice is the form builder's radio field. Multiple choice is
 * multiselect (checkboxes). Dropdowns, consent checkboxes, text, and files
 * stay out.
 */
export function filterableChoiceFields(fields: readonly FieldDef[] | null | undefined): FieldDef[] {
  if (!fields) return [];
  return fields.filter((field) => {
    if (field.type !== "radio" && field.type !== "multiselect") return false;
    return (field.options ?? []).some((option) => option.value !== "");
  });
}

export function activeChoiceFilters(
  fields: readonly FieldDef[] | null | undefined,
  selection: ChoiceFilterSelection,
): ChoiceFilter[] {
  const filters: ChoiceFilter[] = [];
  for (const field of filterableChoiceFields(fields)) {
    const allowed = new Set((field.options ?? []).map((option) => option.value));
    const picked = (selection[field.id] ?? []).filter((value) => allowed.has(value));
    if (picked.length === 0) continue;
    if (field.type === "radio") {
      filters.push({ fieldId: field.id, type: "radio", selected: [picked[0]] });
    } else {
      filters.push({ fieldId: field.id, type: "multiselect", selected: picked });
    }
  }
  return filters;
}

function answerTokens(answer: unknown): string[] {
  if (typeof answer === "string") return answer === "" ? [] : [answer];
  if (!Array.isArray(answer)) return [];
  return answer.filter((item): item is string => typeof item === "string" && item !== "");
}

/**
 * Every active question must match.
 * Radio: the applicant's answer is that one option.
 * Multiselect: the applicant selected any of the ticked options.
 * A question with nothing ticked does not narrow the list.
 */
export function applicationMatchesChoiceFilters(
  answers: Record<string, unknown> | null | undefined,
  filters: readonly ChoiceFilter[],
): boolean {
  if (filters.length === 0) return true;
  const source = answers ?? {};
  return filters.every((filter) => {
    const tokens = answerTokens(source[filter.fieldId]);
    if (filter.type === "radio") {
      const wanted = filter.selected[0];
      return wanted !== undefined && tokens.includes(wanted);
    }
    return filter.selected.some((value) => tokens.includes(value));
  });
}
