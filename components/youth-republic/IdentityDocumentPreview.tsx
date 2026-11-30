"use client";

import { useEffect, useRef, useState } from "react";
import { kindFromUrl, sniffIdentityDocument, type IdentityDocumentKind } from "@/lib/identityReview";

type PreviewPhase =
  | { phase: "loading" }
  | { phase: "blob"; kind: IdentityDocumentKind; src: string }
  | { phase: "direct"; kind: IdentityDocumentKind; src: string }
  | { phase: "failed" };

/**
 * Shows one identity document for the open review only.
 *
 * The signed URL is fetched with cache: "no-store" and drawn from a blob URL
 * that is revoked when this preview unmounts. It is not written to storage.
 * If the storage host blocks that fetch, the signed URL is embedded for this
 * view only — still not stored — using the .jpg / .png / .pdf suffix on the
 * storage path.
 */
export function IdentityDocumentPreview({
  url,
  onReady,
  onUnavailable,
  onReload,
}: {
  url: string;
  onReady: () => void;
  onUnavailable: () => void;
  onReload: () => void;
}) {
  const [state, setState] = useState<PreviewPhase>({ phase: "loading" });
  const onReadyRef = useRef(onReady);
  const onUnavailableRef = useRef(onUnavailable);
  useEffect(() => {
    onReadyRef.current = onReady;
    onUnavailableRef.current = onUnavailable;
  });

  useEffect(() => {
    let cancelled = false;
    let ownedUrl: string | null = null;
    const controller = new AbortController();

    async function load() {
      try {
        const response = await fetch(url, {
          method: "GET",
          cache: "no-store",
          credentials: "omit",
          referrerPolicy: "no-referrer",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("preview_failed");
        const blob = await response.blob();
        const sniffed = await sniffIdentityDocument(response.headers.get("content-type") ?? "", blob);
        if (!sniffed) throw new Error("preview_unsupported");
        const typed = blob.slice(0, blob.size, sniffed.mime);
        ownedUrl = URL.createObjectURL(typed);
        if (cancelled) {
          URL.revokeObjectURL(ownedUrl);
          ownedUrl = null;
          return;
        }
        setState({ phase: "blob", kind: sniffed.kind, src: ownedUrl });
      } catch (err) {
        if (cancelled || (err instanceof DOMException && err.name === "AbortError")) return;
        if (ownedUrl) {
          URL.revokeObjectURL(ownedUrl);
          ownedUrl = null;
        }
        const kind = kindFromUrl(url);
        if (cancelled) return;
        if (kind) setState({ phase: "direct", kind, src: url });
        else {
          setState({ phase: "failed" });
          onUnavailableRef.current();
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
      controller.abort();
      if (ownedUrl) URL.revokeObjectURL(ownedUrl);
    };
  }, [url]);

  if (state.phase === "loading") {
    return <p className="text-sm text-[var(--ink-2)]">Opening the document…</p>;
  }

  if (state.phase === "failed") {
    return (
      <div className="space-y-3">
        <p className="text-sm text-[var(--ink-2)]">
          This document could not be previewed. It was not saved on this device.
        </p>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onReload}>
          Try again
        </button>
      </div>
    );
  }

  const ready = () => onReadyRef.current();
  const unavailable = () => {
    setState({ phase: "failed" });
    onUnavailableRef.current();
  };

  if (state.kind === "image") {
    return (
      // Blob and short-lived signed URLs must not pass through the image optimizer.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={state.src}
        alt="Submitted identity document"
        className="max-w-full h-auto rounded-md border border-[var(--line)]"
        referrerPolicy="no-referrer"
        draggable={false}
        onLoad={ready}
        onError={unavailable}
      />
    );
  }

  return (
    <iframe
      src={state.src}
      title="Submitted identity document"
      className="w-full rounded-md border border-[var(--line)] bg-white"
      style={{ height: 480 }}
      referrerPolicy="no-referrer"
      onLoad={ready}
    />
  );
}
