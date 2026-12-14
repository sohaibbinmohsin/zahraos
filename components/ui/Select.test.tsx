import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { Select } from "./Select";

describe("Select", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shifts menu inward when trigger is near the right edge of a narrow viewport", () => {
    Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: 375 });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      left: 140,
      right: 260,
      top: 50,
      bottom: 86,
      width: 120,
      height: 36,
      x: 140,
      y: 50,
      toJSON: () => {},
    });

    render(
      <Select
        aria-label="Filter by drive"
        value="all"
        onChange={() => {}}
        options={[
          { value: "all", label: "All Drives" },
          { value: "d1", label: "FUNFAIR | Fundraising drive by TCS Rahim Yar Khan" },
        ]}
      />,
    );

    fireEvent.click(screen.getByRole("combobox", { name: "Filter by drive" }));
    const listbox = screen.getByRole("listbox", { name: "Filter by drive" });
    // Trigger is at left=140, right=260 in a 375px viewport; menu should clamp inside viewport.
    expect(listbox.style.left).toBe("-128px");
    expect(listbox.style.maxWidth).toBe("351px");
  });

  it("aligns menu to right edge when there is enough room on the left", () => {
    Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: 800 });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      left: 600,
      right: 760,
      top: 50,
      bottom: 86,
      width: 160,
      height: 36,
      x: 600,
      y: 50,
      toJSON: () => {},
    });

    render(
      <Select
        aria-label="Filter by drive"
        value="all"
        onChange={() => {}}
        options={[
          { value: "all", label: "All Drives" },
          { value: "d1", label: "Cloth Drive 2026" },
        ]}
      />,
    );

    fireEvent.click(screen.getByRole("combobox", { name: "Filter by drive" }));
    const listbox = screen.getByRole("listbox", { name: "Filter by drive" });
    expect(listbox.style.right).toBe("0px");
    expect(listbox.style.left).toBe("auto");
  });
});
