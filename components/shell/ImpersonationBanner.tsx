"use client";

export function ImpersonationBanner({
  targetName,
  onExit,
  pending = false,
  error = null,
}: {
  targetName: string;
  onExit: () => void;
  pending?: boolean;
  error?: string | null;
}) {
  return (
    <div className="impersonation-banner" role="status">
      <p>
        Viewing as <strong>{targetName}</strong>
        <span aria-hidden="true"> — </span>
        <button type="button" onClick={onExit} disabled={pending}>
          {pending ? "Exiting…" : "Exit"}
        </button>
      </p>
      {error && <p className="impersonation-banner-error">{error}</p>}
    </div>
  );
}
