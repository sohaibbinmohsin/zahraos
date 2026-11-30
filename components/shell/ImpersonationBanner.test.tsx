import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ImpersonationBanner } from "./ImpersonationBanner";

describe("ImpersonationBanner", () => {
  it("shows Viewing as the target and exits when asked", async () => {
    const user = userEvent.setup();
    const onExit = vi.fn();
    render(<ImpersonationBanner targetName="Amina Malik" onExit={onExit} />);
    expect(screen.getByRole("status")).toHaveTextContent("Viewing as Amina Malik");
    expect(screen.getByRole("status")).toHaveTextContent("—");
    await user.click(screen.getByRole("button", { name: "Exit" }));
    expect(onExit).toHaveBeenCalledOnce();
  });
});
