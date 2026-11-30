/**
 * Helpers for the identity verification queue.
 *
 * Document numbers and signed URLs must never be written to logs or to the
 * audit reason. verify-volunteer stores the reason on the volunteer
 * (identity_rejection_reason, shown to them) and in admin_action_log, so a
 * reason that contains a CNIC is refused here before it is sent.
 */

/** Copy after verify-volunteer reject. Never claims the file was removed when cleanup failed. */
export function rejectionOutcomeCopy(name: string, identityDocumentRemoved: boolean): string {
  const marked =
    `${name} was marked rejected. They have been shown the reason and will return to this queue after uploading a new document.`;
  if (identityDocumentRemoved) return marked;
  return `${marked} The stored file could not be deleted. Reject again to retry that cleanup.`;
}

const DOCUMENT_NUMBER = /(?<!\d)\d{5}-\d{7}-\d(?!\d)|(?<!\d)\d{13}(?!\d)/;

export type AuditReason =
  | { ok: true; reason: string }
  | { ok: false; reason: "empty" | "contains_document_number" };

export function reasonForAudit(reason: string): AuditReason {
  const trimmed = reason.trim();
  if (!trimmed) return { ok: false, reason: "empty" };
  if (DOCUMENT_NUMBER.test(trimmed)) return { ok: false, reason: "contains_document_number" };
  return { ok: true, reason: trimmed };
}

/** A message safe to show in a toast. Drops URLs and document numbers. */
export function publicErrorMessage(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const message = err.message.trim();
  if (!message || message.length > 160) return fallback;
  if (/https?:\/\//i.test(message)) return fallback;
  if (DOCUMENT_NUMBER.test(message)) return fallback;
  return message;
}

export type IdentityDocumentKind = "image" | "pdf";

export function kindFromContentType(contentType: string): IdentityDocumentKind | null {
  const type = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (type === "image/jpeg" || type === "image/png") return "image";
  if (type === "application/pdf" || type === "application/x-pdf") return "pdf";
  return null;
}

/** Storage paths end in the upload extension (jpg, png, or pdf). */
export function kindFromUrl(url: string): IdentityDocumentKind | null {
  try {
    const path = new URL(url).pathname.toLowerCase();
    if (path.endsWith(".pdf")) return "pdf";
    if (path.endsWith(".png") || path.endsWith(".jpg") || path.endsWith(".jpeg")) return "image";
  } catch {
    return null;
  }
  return null;
}

function readBlobPrefix(blob: Blob, length: number): Promise<Uint8Array> {
  const source = typeof blob.slice === "function" ? blob.slice(0, length) : blob;
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error("read_failed"));
    reader.readAsArrayBuffer(source);
  });
}

function mimeFor(kind: IdentityDocumentKind, contentType: string): string {
  if (kind === "pdf") return "application/pdf";
  const type = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (type === "image/png") return "image/png";
  return "image/jpeg";
}

/** Identify a jpeg, png, or pdf from its header, then from the first bytes. */
export async function sniffIdentityDocument(
  contentType: string,
  blob: Blob,
): Promise<{ kind: IdentityDocumentKind; mime: string } | null> {
  const fromHeader = kindFromContentType(contentType);
  if (fromHeader) return { kind: fromHeader, mime: mimeFor(fromHeader, contentType) };

  const bytes = await readBlobPrefix(blob, 8);
  // %PDF-
  if (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return { kind: "pdf", mime: "application/pdf" };
  }
  // JPEG
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { kind: "image", mime: "image/jpeg" };
  }
  // PNG
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return { kind: "image", mime: "image/png" };
  }
  return null;
}

const DOC_TYPE_LABEL: Record<string, string> = {
  cnic: "CNIC",
  nicop: "NICOP",
  passport: "Passport",
  b_form: "B-Form",
};

export function identityDocumentTypeLabel(idDocType: string | null): string {
  if (!idDocType) return "Identity document";
  return DOC_TYPE_LABEL[idDocType] ?? idDocType;
}
