import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IdentityDocumentPreview } from "./IdentityDocumentPreview";

const SIGNED = "https://files.example/volunteer/vol-1/att-1.jpg?X-Amz-Signature=super-secret";
const PDF = "https://files.example/volunteer/vol-1/att-1.pdf?X-Amz-Signature=super-secret";

function jpegResponse() {
  return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), {
    status: 200,
    headers: { "content-type": "image/jpeg" },
  });
}

describe("IdentityDocumentPreview", () => {
  beforeEach(() => {
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      writable: true,
      value: vi.fn(() => "blob:identity-preview"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      writable: true,
      value: vi.fn(),
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    // Component cleanup can run after this hook. Leave a noop in place so
    // revoking the in-memory preview does not throw once the test ends.
    URL.revokeObjectURL = () => {};
  });

  it("previews an image from memory and does not put the signed URL in the document", async () => {
    vi.mocked(fetch).mockResolvedValue(jpegResponse());
    const onReady = vi.fn();

    render(
      <IdentityDocumentPreview url={SIGNED} onReady={onReady} onUnavailable={vi.fn()} onReload={vi.fn()} />,
    );

    const image = await screen.findByRole("img", { name: "Submitted identity document" });
    expect(image).toHaveAttribute("src", "blob:identity-preview");
    expect(image).toHaveAttribute("referrerPolicy", "no-referrer");
    expect(document.body.innerHTML).not.toContain("super-secret");
    expect(fetch).toHaveBeenCalledWith(
      SIGNED,
      expect.objectContaining({ cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" }),
    );
    expect(localStorage.setItem).not.toHaveBeenCalled();

    fireEvent.load(image);
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it("previews a pdf from memory", async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response(new TextEncoder().encode("%PDF-1.7"), {
        status: 200,
        headers: { "content-type": "application/pdf" },
      }),
    );
    const onReady = vi.fn();

    render(
      <IdentityDocumentPreview url={PDF} onReady={onReady} onUnavailable={vi.fn()} onReload={vi.fn()} />,
    );

    const frame = await screen.findByTitle("Submitted identity document");
    expect(frame).toHaveAttribute("src", "blob:identity-preview");
    expect(document.body.innerHTML).not.toContain("super-secret");
    fireEvent.load(frame);
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it("revokes the blob url when the preview unmounts", async () => {
    vi.mocked(fetch).mockResolvedValue(jpegResponse());
    const { unmount } = render(
      <IdentityDocumentPreview url={SIGNED} onReady={vi.fn()} onUnavailable={vi.fn()} onReload={vi.fn()} />,
    );
    await screen.findByRole("img", { name: "Submitted identity document" });
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:identity-preview");
  });

  it("embeds the signed URL only when the no-store fetch is blocked, and still does not store it", async () => {
    vi.mocked(fetch).mockRejectedValue(new TypeError("Failed to fetch"));
    render(
      <IdentityDocumentPreview url={PDF} onReady={vi.fn()} onUnavailable={vi.fn()} onReload={vi.fn()} />,
    );

    const frame = await screen.findByTitle("Submitted identity document");
    expect(frame).toHaveAttribute("src", PDF);
    expect(frame).toHaveAttribute("referrerPolicy", "no-referrer");
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(localStorage.setItem).not.toHaveBeenCalled();
    expect(sessionStorage.setItem).not.toHaveBeenCalled();
  });

  it("does not embed a signed URL it cannot identify", async () => {
    vi.mocked(fetch).mockRejectedValue(new TypeError("Failed to fetch"));
    const onUnavailable = vi.fn();
    const onReload = vi.fn();
    render(
      <IdentityDocumentPreview
        url="https://files.example/download?X-Amz-Signature=super-secret"
        onReady={vi.fn()}
        onUnavailable={onUnavailable}
        onReload={onReload}
      />,
    );

    expect(await screen.findByText(/not saved on this device/i)).toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain("super-secret");
    expect(onUnavailable).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it("does not log the signed URL", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    vi.mocked(fetch).mockResolvedValue(jpegResponse());
    render(
      <IdentityDocumentPreview url={SIGNED} onReady={vi.fn()} onUnavailable={vi.fn()} onReload={vi.fn()} />,
    );
    await screen.findByRole("img", { name: "Submitted identity document" });
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    for (const spy of [error, log]) {
      expect(JSON.stringify(spy.mock.calls)).not.toContain("super-secret");
    }
  });
});
