"use client";

import type { FieldDef } from "@/lib/forms";
import type { ChoiceFilterSelection } from "@/lib/applicationAnswerFilters";

interface ApplicationAnswerFilterDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  driveName: string;
  fields: FieldDef[];
  loading: boolean;
  error: string | null;
  selection: ChoiceFilterSelection;
  onChange: (fieldId: string, values: string[]) => void;
  onClear: () => void;
}

export function ApplicationAnswerFilterDrawer({
  isOpen,
  onClose,
  driveName,
  fields,
  loading,
  error,
  selection,
  onChange,
  onClear,
}: ApplicationAnswerFilterDrawerProps) {
  if (!isOpen) return null;

  const hasSelection = Object.values(selection).some((values) => values.length > 0);

  return (
    <>
      <div className="drawer-backdrop open" onClick={onClose} />
      <div
        className="drawer open"
        role="dialog"
        aria-modal="true"
        aria-labelledby="answer-filter-title"
      >
        <div className="drawer-header">
          <div>
            <div id="answer-filter-title" className="drawer-title">
              Filter applications
            </div>
            <div className="text-xs text-[var(--ink-2)] mt-0.5">
              Drive: <b className="text-[var(--ink)]">{driveName}</b>
            </div>
          </div>
          <button
            type="button"
            className="text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer p-1"
            onClick={onClose}
            aria-label="Close drawer"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="drawer-body">
          {loading ? (
            <p className="text-sm text-[var(--ink-2)]">Loading form questions…</p>
          ) : error ? (
            <p className="text-sm text-[var(--ink-2)]">{error}</p>
          ) : fields.length === 0 ? (
            <p className="text-sm text-[var(--ink-2)]">
              This drive has no single-choice or multiple-choice questions.
            </p>
          ) : (
            <>
              <p className="text-sm text-[var(--ink-2)]">
                Single choice matches one option. Multiple choice matches any ticked option.
              </p>
              {fields.map((field) => {
                const selected = selection[field.id] ?? [];
                const multiple = field.type === "multiselect";
                return (
                  <fieldset
                    key={field.id}
                    className="m-0 min-w-0 p-4 rounded-xl bg-white border border-[var(--line)] shadow-sm"
                  >
                    <legend className="text-sm font-semibold text-[var(--ink)] px-1">
                      {field.label}
                    </legend>
                    <p className="text-xs text-[var(--ink-3)] mt-1 mb-2">
                      {multiple ? "Matches any ticked option" : "Matches this option"}
                    </p>
                    <div className="flex flex-col gap-2">
                      {(field.options ?? []).map((option) => {
                        const checked = selected.includes(option.value);
                        return (
                          <label
                            key={option.value}
                            className="flex items-center gap-2 text-sm text-[var(--ink)] cursor-pointer"
                          >
                            <input
                              type={multiple ? "checkbox" : "radio"}
                              name={multiple ? undefined : `answer-filter-${field.id}`}
                              className={multiple ? "brand-checkbox" : undefined}
                              value={option.value}
                              checked={checked}
                              onChange={() => {
                                if (multiple) {
                                  onChange(
                                    field.id,
                                    checked
                                      ? selected.filter((value) => value !== option.value)
                                      : [...selected, option.value],
                                  );
                                } else {
                                  onChange(field.id, [option.value]);
                                }
                              }}
                            />
                            <span>{option.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                );
              })}
            </>
          )}
        </div>

        <div className="drawer-footer">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onClear}
            disabled={!hasSelection}
          >
            Clear filters
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </>
  );
}
