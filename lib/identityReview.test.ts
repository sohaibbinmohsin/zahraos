import { describe, expect, it } from "vitest";
import {
  identityDocumentTypeLabel,
  kindFromContentType,
  kindFromUrl,
  publicErrorMessage,
  reasonForAudit,
  rejectionOutcomeCopy,
  sniffIdentityDocument,
} from "./identityReview";

describe("reasonForAudit", () => {
  it("requires a reason and refuses document numbers", () => {
    expect(reasonForAudit("  ")).toEqual({ ok: false, reason: "empty" });
    expect(reasonForAudit("35202-1234567-1")).toEqual({ ok: false, reason: "contains_document_number" });
    expect(reasonForAudit("blurry 3520212345671 scan")).toEqual({
      ok: false,
      reason: "contains_document_number",
    });
    expect(reasonForAudit("  Photo is blurry  ")).toEqual({ ok: true, reason: "Photo is blurry" });
  });
});

describe("rejectionOutcomeCopy", () => {
  it("says the volunteer was marked rejected, and does not claim the file was removed when cleanup failed", () => {
    const removed = rejectionOutcomeCopy("Aisha Khan", true);
    expect(removed).toMatch(/Aisha Khan was marked rejected/);
    expect(removed).toMatch(/shown the reason/);
    expect(removed).toMatch(/return to this queue after uploading a new document/);
    expect(removed).not.toMatch(/removed|deleted|pending/i);

    const kept = rejectionOutcomeCopy("Aisha Khan", false);
    expect(kept.startsWith(removed)).toBe(true);
    expect(kept).toMatch(/could not be deleted/);
    expect(kept).toMatch(/Reject again/);
    expect(kept).not.toMatch(/document was removed|was removed/i);
  });
});

describe("publicErrorMessage", () => {
  it("hides urls, document numbers, and long messages", () => {
    expect(publicErrorMessage(new Error("forbidden"), "fallback")).toBe("forbidden");
    expect(publicErrorMessage(new Error("https://files.example/a.jpg?sig=1"), "fallback")).toBe("fallback");
    expect(publicErrorMessage(new Error("bad 35202-1234567-1"), "fallback")).toBe("fallback");
    expect(publicErrorMessage(new Error("x".repeat(161)), "fallback")).toBe("fallback");
    expect(publicErrorMessage("nope", "fallback")).toBe("fallback");
  });
});

describe("identity document detection", () => {
  it("reads jpeg, png, and pdf from the content type or the storage path", () => {
    expect(kindFromContentType("image/jpeg; charset=binary")).toBe("image");
    expect(kindFromContentType("image/png")).toBe("image");
    expect(kindFromContentType("application/pdf")).toBe("pdf");
    expect(kindFromContentType("text/html")).toBeNull();

    const signed = "https://files.example/volunteer/vol-1/att-1.jpg?X-Amz-Signature=secret";
    expect(kindFromUrl(signed)).toBe("image");
    expect(kindFromUrl("https://files.example/volunteer/vol-1/att-1.PNG?x=1")).toBe("image");
    expect(kindFromUrl("https://files.example/volunteer/vol-1/att-1.pdf")).toBe("pdf");
    expect(kindFromUrl("https://files.example/volunteer/vol-1/att-1")).toBeNull();
  });

  it("sniffs jpeg and pdf bytes when the content type is generic", async () => {
    const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])]);
    await expect(sniffIdentityDocument("application/octet-stream", jpeg)).resolves.toEqual({
      kind: "image",
      mime: "image/jpeg",
    });

    const pdf = new Blob([new TextEncoder().encode("%PDF-1.7")]);
    await expect(sniffIdentityDocument("", pdf)).resolves.toEqual({
      kind: "pdf",
      mime: "application/pdf",
    });

    const png = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])]);
    await expect(sniffIdentityDocument("application/octet-stream", png)).resolves.toEqual({
      kind: "image",
      mime: "image/png",
    });
  });

  it("labels known document types", () => {
    expect(identityDocumentTypeLabel("cnic")).toBe("CNIC");
    expect(identityDocumentTypeLabel(null)).toBe("Identity document");
    expect(identityDocumentTypeLabel("other")).toBe("other");
  });
});
