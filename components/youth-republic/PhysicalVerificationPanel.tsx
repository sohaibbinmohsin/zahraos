"use client";

import { useState } from "react";
import { useToast } from "@/components/shell/ToastContext";
import {
  lookupVolunteerForVerification,
  verifyVolunteer,
  type VerificationLookupVolunteer,
  type VolunteerIdentityStatus,
} from "@/lib/youthRepublicFunctions";
import { identityDocumentTypeLabel, publicErrorMessage } from "@/lib/identityReview";

function statusBadge(status: VolunteerIdentityStatus): { label: string; className: string } {
  switch (status) {
    case "active":
      return { label: "Verified", className: "badge-pos" };
    case "rejected":
      return { label: "Rejected", className: "badge-neg" };
    case "inactive":
      return { label: "Inactive", className: "badge-neu" };
    default:
      return { label: "Pending verification", className: "badge-pend" };
  }
}

export function PhysicalVerificationPanel({
  staffToken,
  organizationId,
  onVerified,
}: {
  staffToken: string;
  organizationId: string | null;
  onVerified?: () => void;
}) {
  const { showToast } = useToast();
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchedQuery, setSearchedQuery] = useState<string | null>(null);
  const [match, setMatch] = useState<VerificationLookupVolunteer | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;

    setSearching(true);
    setAcknowledged(false);
    try {
      const result = await lookupVolunteerForVerification(
        {
          organizationId: organizationId ?? undefined,
          query: trimmed,
        },
        staffToken,
      );
      setMatch(result.volunteer);
      setSearchedQuery(trimmed);
    } catch (err) {
      setMatch(null);
      setSearchedQuery(null);
      showToast(
        publicErrorMessage(err, "Could not look up that volunteer. Please try again."),
        "error",
      );
    } finally {
      setSearching(false);
    }
  }

  async function handleApprove() {
    if (!match || !acknowledged || submitting) return;
    setSubmitting(true);
    try {
      await verifyVolunteer(
        {
          volunteerId: match.id,
          decision: "verify",
          method: "physical",
          organizationId: organizationId ?? undefined,
        },
        staffToken,
      );
      setMatch((prev) => (prev ? { ...prev, status: "active" } : prev));
      setAcknowledged(false);
      showToast(`${match.fullName} (${match.volunteerCode}) is now verified.`);
      onVerified?.();
    } catch (err) {
      showToast(
        publicErrorMessage(err, "Could not complete physical verification."),
        "error",
      );
    } finally {
      setSubmitting(false);
    }
  }

  const canApprove =
    match !== null &&
    (match.status === "pending_verification" || match.status === "rejected");
  const badge = match ? statusBadge(match.status) : null;

  return (
    <div className="space-y-6">
      <form onSubmit={handleSearch} className="panel p-5 space-y-3">
        <label htmlFor="physicalVerifyLookup" className="block text-sm font-medium text-[var(--ink)]">
          Volunteer ID or email
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            id="physicalVerifyLookup"
            type="search"
            className="search-input flex-1"
            placeholder="Enter exact Volunteer ID (e.g. YR-2026-000001) or email"
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button
            type="submit"
            className="btn btn-primary btn-sm"
            disabled={searching || !query.trim()}
            aria-busy={searching || undefined}
          >
            {searching ? "Searching…" : "Search"}
          </button>
        </div>
        <p className="text-xs text-[var(--ink-2)]">
          Exact Volunteer ID or email address required.
        </p>
      </form>

      {searchedQuery && !searching && !match && (
        <div className="panel p-8 text-center">
          <p className="text-sm text-[var(--ink-2)]">
            No volunteer found matching that exact Volunteer ID or email.
          </p>
        </div>
      )}

      {match && badge && (
        <div className="panel p-6 space-y-5">
          <div className="flex items-start justify-between gap-3 flex-wrap border-b border-[var(--line)] pb-4">
            <div>
              <h2 className="text-lg font-semibold text-[var(--ink)]">{match.fullName}</h2>
              <p className="font-mono text-xs text-[var(--ink-2)] mt-0.5">{match.volunteerCode}</p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {match.physicalVerificationRequested && match.status !== "active" && (
                <span className="badge badge-pend">In-person requested</span>
              )}
              <span className={`badge ${badge.className}`}>{badge.label}</span>
            </div>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
            <div>
              <dt className="text-[var(--ink-2)]">Document type</dt>
              <dd className="font-medium text-[var(--ink)] mt-0.5">
                {identityDocumentTypeLabel(match.idDocType)}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--ink-2)]">Document number</dt>
              <dd className="font-mono font-medium text-[var(--ink)] mt-0.5">
                {match.idDocNumber || "—"}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--ink-2)]">Date of birth</dt>
              <dd className="text-[var(--ink)] mt-0.5">{match.dob || "—"}</dd>
            </div>
            <div>
              <dt className="text-[var(--ink-2)]">City</dt>
              <dd className="text-[var(--ink)] mt-0.5">{match.city || "—"}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[var(--ink-2)]">Institution</dt>
              <dd className="text-[var(--ink)] mt-0.5">{match.institution || "—"}</dd>
            </div>
          </dl>

          {match.status === "active" && (
            <p className="text-sm text-[var(--st-pos-fg)] font-medium pt-2 border-t border-[var(--line)]">
              This volunteer is already verified.
            </p>
          )}

          {match.status === "inactive" && (
            <p className="text-sm text-[var(--ink-2)] pt-2 border-t border-[var(--line)]">
              This volunteer account is inactive and cannot be verified.
            </p>
          )}

          {canApprove && (
            <div className="pt-4 border-t border-[var(--line)] space-y-4">
              <label className="flex items-start gap-2.5 text-sm text-[var(--ink)] cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={acknowledged}
                  disabled={submitting}
                  onChange={(e) => setAcknowledged(e.target.checked)}
                />
                <span>
                  I have physically inspected this volunteer&rsquo;s original government ID and confirmed it matches the details above.
                </span>
              </label>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!acknowledged || submitting}
                  aria-busy={submitting || undefined}
                  onClick={() => void handleApprove()}
                >
                  {submitting ? "Approving…" : "Approve verification"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
