"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { useSelectedOrg, useShellStaffToken } from "@/components/shell/AppShell";
import { AccessDeniedGate } from "@/components/shell/AccessDeniedGate";
import { useStaffPermissions } from "@/components/shell/useStaffPermissions";
import { useToast } from "@/components/shell/ToastContext";
import { Modal } from "@/components/ui/Modal";
import { ListPageSkeleton } from "@/components/ui/skeletons";
import { IdentityDocumentPreview } from "@/components/youth-republic/IdentityDocumentPreview";
import { PhysicalVerificationPanel } from "@/components/youth-republic/PhysicalVerificationPanel";
import {
  getAttachment,
  listPendingVolunteers,
  verifyVolunteer,
  type PendingVolunteer,
} from "@/lib/youthRepublicFunctions";
import {
  identityDocumentTypeLabel,
  publicErrorMessage,
  reasonForAudit,
  rejectionOutcomeCopy,
} from "@/lib/identityReview";

const PAGE_SIZE = 25;
// Signed download URLs expire after 300s. Drop ours before that so a reviewer
// does not keep looking at a URL the browser can no longer load.
const PREVIEW_TTL_MS = 240_000;

function formatSubmitted(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export default function IdentityVerificationPage() {
  const staffToken = useShellStaffToken();
  const organizationId = useSelectedOrg();
  const perms = useStaffPermissions();
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<"queue" | "physical">("queue");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [offset, setOffset] = useState(0);

  const [review, setReview] = useState<PendingVolunteer | null>(null);
  // Held only while the review dialog is open. Never written to SWR, storage, or logs.
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [previewReady, setPreviewReady] = useState(false);
  const [previewExpired, setPreviewExpired] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [confirmingApprove, setConfirmingApprove] = useState(false);
  const [busy, setBusy] = useState<"verify" | "reject" | null>(null);
  const [cleanupRetry, setCleanupRetry] = useState<string | null>(null);
  const [previewGeneration, setPreviewGeneration] = useState(0);
  const requestRef = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const canQueue = Boolean(perms.canVerifyIdentity);
  const canPhysical = Boolean(perms.canVerifyIdentityPhysical || perms.canVerifyIdentity);
  const canAccess = Boolean(canQueue || canPhysical);
  const showPhysicalOnly = !canQueue && canPhysical;
  const effectiveTab = showPhysicalOnly ? "physical" : activeTab;

  const canReview = Boolean(canQueue && staffToken);
  const {
    data,
    isLoading,
    mutate,
  } = useSWR(
    canReview ? ["listPendingVolunteers", debouncedSearch, offset] : null,
    async () =>
      listPendingVolunteers(
        {
          limit: PAGE_SIZE,
          offset,
          search: debouncedSearch.trim() || undefined,
        },
        staffToken!,
      ),
    {
      shouldRetryOnError: false,
      revalidateOnFocus: false,
      onError: (err) =>
        showToast(publicErrorMessage(err, "Could not load the verification queue."), "error"),
    },
  );

  const volunteers = (data?.volunteers ?? []).filter((v) => Boolean(v.idDocAttachmentId));
  const total = data?.total ?? 0;

  const closeReview = useCallback(() => {
    requestRef.current += 1;
    setReview(null);
    setSignedUrl(null);
    setOpening(false);
    setPreviewReady(false);
    setPreviewExpired(false);
    setReason("");
    setReasonError(null);
    setConfirmingApprove(false);
    setBusy(null);
    setCleanupRetry(null);
  }, []);

  const loadDocument = useCallback(
    async (volunteer: PendingVolunteer) => {
      if (!staffToken || !volunteer.idDocAttachmentId) return;
      const request = ++requestRef.current;
      setSignedUrl(null);
      setPreviewReady(false);
      setPreviewExpired(false);
      setOpening(true);
      try {
        const { url } = await getAttachment({ attachmentId: volunteer.idDocAttachmentId }, staffToken);
        if (requestRef.current !== request) return;
        setPreviewGeneration((current) => current + 1);
        setSignedUrl(url);
      } catch (err) {
        if (requestRef.current !== request) return;
        showToast(publicErrorMessage(err, "Could not open the identity document."), "error");
      } finally {
        if (requestRef.current === request) setOpening(false);
      }
    },
    [showToast, staffToken],
  );

  function openReview(volunteer: PendingVolunteer) {
    setReview(volunteer);
    setReason("");
    setReasonError(null);
    setConfirmingApprove(false);
    setCleanupRetry(null);
    setPreviewReady(false);
    setSignedUrl(null);
    if (volunteer.idDocAttachmentId) void loadDocument(volunteer);
  }

  useEffect(() => {
    if (!signedUrl) return;
    const timer = window.setTimeout(() => {
      setSignedUrl(null);
      setPreviewReady(false);
      setPreviewExpired(true);
    }, PREVIEW_TTL_MS);
    return () => window.clearTimeout(timer);
  }, [signedUrl]);

  async function submit(decision: "verify" | "reject", auditReason?: string) {
    if (!staffToken || !review) return;
    if (decision === "verify" && !previewReady) {
      setConfirmingApprove(false);
      return;
    }
    setBusy(decision);
    try {
      const result = await verifyVolunteer(
        decision === "reject"
          ? { volunteerId: review.id, decision, reason: auditReason }
          : { volunteerId: review.id, decision },
        staffToken,
      );
      if (decision === "reject" && result.identityDocumentRemoved === false) {
        const message = rejectionOutcomeCopy(review.fullName, false);
        setCleanupRetry(message);
        setBusy(null);
        showToast(message, "error");
        await mutate();
        return;
      }
      showToast(
        decision === "verify"
          ? `${review.fullName} is now active.`
          : rejectionOutcomeCopy(review.fullName, true),
      );
      closeReview();
      await mutate();
    } catch (err) {
      showToast(
        publicErrorMessage(
          err,
          decision === "verify" ? "Could not approve this identity." : "Could not reject this identity.",
        ),
        "error",
      );
      setBusy(null);
    }
  }

  function submitReject() {
    const audited = reasonForAudit(reason);
    if (!audited.ok) {
      setReasonError(
        audited.reason === "contains_document_number"
          ? "Take the document number out of the reason. It is not stored with the decision."
          : "A reason is required.",
      );
      return;
    }
    void submit("reject", audited.reason);
  }

  if (canAccess && !staffToken) {
    return <ListPageSkeleton columns={6} rows={8} filterBar={false} toolbarItems={1} />;
  }

  if (effectiveTab === "queue" && isLoading && volunteers.length === 0 && canReview) {
    return (
      <AccessDeniedGate allowed={canAccess} sectionName="Identity Verification">
        <ListPageSkeleton columns={6} rows={8} filterBar={false} toolbarItems={1} />
      </AccessDeniedGate>
    );
  }

  const rangeStart = total === 0 ? 0 : offset + 1;
  const rangeEnd = Math.min(offset + volunteers.length, total);

  return (
    <AccessDeniedGate allowed={canAccess} sectionName="Identity Verification">
      <div className="space-y-6">
        <div className="page-header">
          <div>
            <h1 className="page-title">Identity Verification</h1>
            <p className="text-sm text-[var(--ink-2)] mt-1 max-w-2xl">
              {effectiveTab === "physical"
                ? "Look up a volunteer by their exact Volunteer ID or email to complete in-person verification."
                : "Volunteers waiting for identity verification. Approving marks them active. Rejecting marks them rejected, shows them the reason, and they return to this queue after uploading a new document."}
            </p>
          </div>
          {effectiveTab === "queue" && (
            <div className="page-toolbar">
              <label htmlFor="identitySearch" className="sr-only">
                Search
              </label>
              <input
                id="identitySearch"
                type="search"
                className="search-input"
                placeholder="Search by name or volunteer code"
                autoComplete="off"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setOffset(0);
                }}
              />
            </div>
          )}
        </div>

        {canQueue && canPhysical && (
          <div className="flex gap-2 border-b border-[var(--line)] pb-3" role="tablist" aria-label="Verification mode">
            <button
              type="button"
              role="tab"
              aria-selected={effectiveTab === "queue"}
              className={`btn btn-sm ${effectiveTab === "queue" ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setActiveTab("queue")}
            >
              Document Queue
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={effectiveTab === "physical"}
              className={`btn btn-sm ${effectiveTab === "physical" ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setActiveTab("physical")}
            >
              Physical Verification
            </button>
          </div>
        )}

        {effectiveTab === "physical" && staffToken ? (
          <PhysicalVerificationPanel
            staffToken={staffToken}
            organizationId={organizationId}
            onVerified={canQueue ? () => void mutate() : undefined}
          />
        ) : (
          <>
            <div className="table-card">
          <div className="table-responsive-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Volunteer</th>
                  <th>Document</th>
                  <th>City</th>
                  <th>Institution</th>
                  <th>Submitted</th>
                  <th style={{ textAlign: "right" }}>Review</th>
                </tr>
              </thead>
              <tbody>
                {volunteers.map((volunteer) => (
                  <tr key={volunteer.id}>
                    <td>
                      <div className="font-bold text-[var(--ink)]">{volunteer.fullName}</div>
                      <div className="font-mono text-xs text-[var(--ink-2)] mt-0.5">
                        {volunteer.volunteerCode}
                      </div>
                    </td>
                    <td>
                      <div>{identityDocumentTypeLabel(volunteer.idDocType)}</div>
                      <div className="text-xs text-[var(--ink-2)] mt-0.5">
                        {volunteer.idDocAttachmentId
                          ? "On file"
                          : volunteer.physicalVerificationRequested
                          ? "In-person requested"
                          : "Awaiting document"}
                      </div>
                    </td>
                    <td>{volunteer.city}</td>
                    <td>
                      <div>{volunteer.institution}</div>
                      {volunteer.institutionBranch && (
                        <div className="text-xs text-[var(--ink-2)]">{volunteer.institutionBranch}</div>
                      )}
                    </td>
                    <td>{formatSubmitted(volunteer.submittedAt)}</td>
                    <td style={{ textAlign: "right" }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        onClick={() => openReview(volunteer)}
                      >
                        Review
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {volunteers.length === 0 && !isLoading && (
          <div className="panel p-8 text-center">
            <p className="text-sm text-[var(--ink-2)]">
              {debouncedSearch.trim()
                ? "No pending volunteers match that search."
                : "No volunteers are waiting for identity verification."}
            </p>
          </div>
        )}

        {total > 0 && (
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-[var(--ink-2)]">
              Showing {rangeStart}–{rangeEnd} of {total}
            </p>
            {total > PAGE_SIZE && (
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={offset === 0}
                  onClick={() => setOffset((current) => Math.max(0, current - PAGE_SIZE))}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={offset + PAGE_SIZE >= total}
                  onClick={() => setOffset((current) => current + PAGE_SIZE)}
                >
                  Next
                </button>
              </div>
            )}
          </div>
        )}

        <Modal
          isOpen={review !== null}
          onClose={closeReview}
          title="Review identity document"
          description={review ? `${review.fullName} · ${review.volunteerCode}` : undefined}
          maxWidth={720}
          footer={
            review?.idDocAttachmentId ? (
              confirmingApprove ? (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busy !== null}
                    onClick={() => setConfirmingApprove(false)}
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busy !== null}
                    aria-busy={busy === "verify" || undefined}
                    onClick={() => void submit("verify")}
                  >
                    {busy === "verify" ? "Approving…" : "Confirm approval"}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={!previewReady || busy !== null}
                    onClick={() => setConfirmingApprove(true)}
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={!reason.trim() || busy !== null}
                    aria-busy={busy === "reject" || undefined}
                    onClick={submitReject}
                  >
                    {busy === "reject" ? "Rejecting…" : "Reject"}
                  </button>
                </>
              )
            ) : (
              <button type="button" className="btn btn-secondary btn-sm" onClick={closeReview}>
                Close
              </button>
            )
          }
        >
          {review && (
            <div className="space-y-4">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                <div>
                  <dt className="text-[var(--ink-2)]">Document type</dt>
                  <dd>{identityDocumentTypeLabel(review.idDocType)}</dd>
                </div>
                <div>
                  <dt className="text-[var(--ink-2)]">Document number</dt>
                  <dd>{review.idDocNumber || "—"}</dd>
                </div>
                <div>
                  <dt className="text-[var(--ink-2)]">Date of birth</dt>
                  <dd>{review.dob || "—"}</dd>
                </div>
                <div>
                  <dt className="text-[var(--ink-2)]">City</dt>
                  <dd>{review.city || "—"}</dd>
                </div>
              </dl>

              {review.idDocAttachmentId ? (
                <div className="space-y-3">
                  {signedUrl && (
                    <IdentityDocumentPreview
                      key={previewGeneration}
                      url={signedUrl}
                      onReady={() => setPreviewReady(true)}
                      onUnavailable={() => setPreviewReady(false)}
                      onReload={() => void loadDocument(review)}
                    />
                  )}
                  {!signedUrl && opening && (
                    <p className="text-sm text-[var(--ink-2)]">Opening the document…</p>
                  )}
                  {!signedUrl && previewExpired && (
                    <div className="space-y-3">
                      <p className="text-sm text-[var(--ink-2)]">
                        This preview expired. Load it again to keep reviewing.
                      </p>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => void loadDocument(review)}
                      >
                        Load again
                      </button>
                    </div>
                  )}
                  {confirmingApprove ? (
                    <p className="text-sm text-[var(--ink)]">
                      Approve this document and mark {review.fullName} active?
                    </p>
                  ) : (
                    <div>
                      <label htmlFor="identity-reject-reason" className="text-sm font-medium text-[var(--ink)]">
                        Reason for rejection
                      </label>
                      <textarea
                        id="identity-reject-reason"
                        className="form-textarea mt-1"
                        rows={3}
                        maxLength={500}
                        autoComplete="off"
                        value={reason}
                        aria-describedby="identity-reject-hint"
                        onChange={(e) => {
                          setReason(e.target.value);
                          setReasonError(null);
                        }}
                      />
                      <p id="identity-reject-hint" className="text-xs text-[var(--ink-2)] mt-1">
                        Required to reject. The volunteer is marked rejected and shown this reason.
                        They return to this queue after uploading a new document. Do not include the
                        document number.
                      </p>
                      {cleanupRetry && (
                        <p className="text-xs text-[var(--st-neg-fg)] mt-1" role="alert">
                          {cleanupRetry}
                        </p>
                      )}
                      {reasonError && (
                        <p className="text-xs text-[var(--st-neg-fg)] mt-1" role="alert">
                          {reasonError}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-sm text-[var(--ink-2)]">
                  {review.physicalVerificationRequested
                    ? "This volunteer opted for in-person verification instead of uploading a document. Use the Physical Verification tab to approve after inspecting their original ID."
                    : "No identity document is on file. They stay in this queue until they upload one."}
                </p>
              )}
            </div>
          )}
        </Modal>
          </>
        )}
      </div>
    </AccessDeniedGate>
  );
}
