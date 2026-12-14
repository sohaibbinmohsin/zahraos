"use client";

import { useEffect, useState } from "react";
import {
  getAttachment,
  getVolunteerDetail,
  type ApplicationListRow,
  type DecideApplicationPayload,
  type VolunteerDetail,
} from "@/lib/youthRepublicFunctions";
import { applicationAnswerRows, attachmentFieldLabel } from "@/lib/applicationAnswers";
import { CandidateProfileCard } from "@/components/youth-republic/CandidateProfileCard";

type Decision = DecideApplicationPayload["decision"];

const PENDING_STATUSES = ["pending_review", "submitted", "under_review"];

const DECISION_META: Record<Decision, { label: string; loadingLabel: string; variant: string }> = {
  selected: { label: "Select", loadingLabel: "Selecting…", variant: "btn-primary" },
  waitlisted: { label: "Waitlist", loadingLabel: "Waitlisting…", variant: "btn-secondary" },
  rejected: { label: "Reject", loadingLabel: "Rejecting…", variant: "btn-danger" },
  pending_review: { label: "Reconsider", loadingLabel: "Moving to review…", variant: "btn-primary" },
};

interface ApplicationReviewDrawerProps {
  application: ApplicationListRow | null;
  isOpen: boolean;
  onClose: () => void;
  onDecide: (applicationId: string, decision: DecideApplicationPayload["decision"]) => Promise<void>;
  canTriage?: boolean;
  organizationId?: string | null;
  staffToken?: string | null;
}

export const UNVERIFIED_SELECT_ERROR =
  "Unverified profile applications can only be waitlisted or rejected.";

export function ApplicationReviewDrawer({
  application,
  isOpen,
  onClose,
  onDecide,
  canTriage = true,
  organizationId = null,
  staffToken = null,
}: ApplicationReviewDrawerProps) {
  const [pending, setPending] = useState<Decision | null>(null);
  const [reconsideringFor, setReconsideringFor] = useState<string | null>(null);
  const [decisionError, setDecisionError] = useState<{ appId: string; message: string } | null>(null);
  const [activeTab, setActiveTab] = useState<"responses" | "engagement">("responses");

  // Attachment signed URLs keyed by attachmentId
  const [attachmentUrls, setAttachmentUrls] = useState<Record<string, string>>({});
  const [attachmentErrors, setAttachmentErrors] = useState<Record<string, boolean>>({});
  const [loadingAttachments, setLoadingAttachments] = useState(false);
  const [nonImageAttachments, setNonImageAttachments] = useState<Record<string, boolean>>({});
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  // Lazy-loaded volunteer detail for Prior Engagement tab
  const [volunteerDetail, setVolunteerDetail] = useState<VolunteerDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const submitting = pending !== null;
  const appId = application?.id ?? null;
  const volunteerId = application?.volunteerId ?? null;

  useEffect(() => {
    setActiveTab("responses");
    setLightboxUrl(null);
  }, [appId]);

  useEffect(() => {
    if (!lightboxUrl) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setLightboxUrl(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxUrl]);

  // Fetch signed URLs for all form attachments when drawer opens
  useEffect(() => {
    const entries = Object.values(application?.attachmentIdsByField ?? {}).flat();
    if (!isOpen || !staffToken || entries.length === 0) {
      setAttachmentUrls({});
      setAttachmentErrors({});
      setNonImageAttachments({});
      setLoadingAttachments(false);
      return;
    }

    let cancelled = false;
    setLoadingAttachments(true);
    setAttachmentErrors({});
    setNonImageAttachments({});

    Promise.all(
      entries.map(async (fileId) => {
        try {
          const { url } = await getAttachment({ attachmentId: fileId }, staffToken);
          return { fileId, url, ok: true as const };
        } catch {
          return { fileId, url: "", ok: false as const };
        }
      }),
    ).then((results) => {
      if (cancelled) return;
      const urls: Record<string, string> = {};
      const errs: Record<string, boolean> = {};
      for (const r of results) {
        if (r.ok) urls[r.fileId] = r.url;
        else errs[r.fileId] = true;
      }
      setAttachmentUrls(urls);
      setAttachmentErrors(errs);
      setLoadingAttachments(false);
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen, appId, application?.attachmentIdsByField, staffToken]);

  // Lazy-load prior engagement via getVolunteerDetail
  useEffect(() => {
    if (!isOpen || !organizationId || !staffToken || !volunteerId) {
      setVolunteerDetail(null);
      setDetailError(null);
      setLoadingDetail(false);
      return;
    }

    let cancelled = false;
    setLoadingDetail(true);
    setDetailError(null);
    setVolunteerDetail(null);

    const req = typeof getVolunteerDetail === "function"
      ? getVolunteerDetail({ organizationId, volunteerId }, staffToken)
      : undefined;
    if (!req || typeof req.then !== "function") {
      setLoadingDetail(false);
      return;
    }

    req
      .then((detail) => {
        if (cancelled) return;
        setVolunteerDetail(detail ?? null);
        setLoadingDetail(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setDetailError(err instanceof Error ? err.message : "Could not load prior engagement.");
        setLoadingDetail(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, organizationId, staffToken, volunteerId]);

  if (!isOpen || !application) return null;

  const reconsidering = reconsideringFor === application.id;
  const activeError = decisionError?.appId === application.id ? decisionError.message : null;

  async function handleDecision(decision: Decision) {
    if (!application) return;
    setDecisionError(null);
    setPending(decision);
    try {
      await onDecide(application.id, decision);
      onClose();
    } catch (err) {
      const raw = err instanceof Error ? err.message : "Could not update application.";
      const message = raw === "volunteer_unverified" ? UNVERIFIED_SELECT_ERROR : raw;
      setDecisionError({ appId: application.id, message });
    } finally {
      setPending(null);
    }
  }

  const isPending = PENDING_STATUSES.includes(application.status);
  const answerRows = applicationAnswerRows(application.answers, application.formSnapshot);
  const attachmentEntries = Object.entries(application.attachmentIdsByField ?? {});

  const priorApplications = (volunteerDetail?.applications ?? []).filter((a) => a.id !== application.id);
  const totalVerifiedHours = (volunteerDetail?.activity ?? []).reduce(
    (sum, a) => sum + (a.hoursVerified ?? (a.verificationStatus === "verified" ? a.hoursSubmitted : 0)),
    0,
  );

  const statusBadgeClass =
    application.status === "selected"
      ? "badge-pos"
      : application.status === "waitlisted"
      ? "badge-prog"
      : application.status === "rejected"
      ? "badge-neg"
      : "badge-pend";

  return (
    <>
      <div className="drawer-backdrop open" onClick={onClose} />
      <div className="drawer open" role="dialog" aria-modal="true" aria-labelledby="review-drawer-title">
        {/* Drawer Header */}
        <div className="drawer-header">
          <div>
            <div id="review-drawer-title" className="drawer-title">
              Candidate Application Review
            </div>
            <div className="text-xs text-[var(--ink-2)] mt-0.5">
              Target Drive: <b className="text-[var(--ink)]">{application.opportunityName}</b>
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

        {/* Drawer Body */}
        <div className="drawer-body">
          {/* Unified Candidate Profile Card */}
          <CandidateProfileCard
            name={application.applicantName || application.volunteerName}
            volunteerCode={application.volunteerCode ?? volunteerDetail?.volunteerCode}
            email={application.applicantEmail ?? volunteerDetail?.email}
            phone={application.applicantPhone ?? volunteerDetail?.phone}
            city={application.volunteerCity ?? volunteerDetail?.city}
            province={application.volunteerProvince ?? volunteerDetail?.province}
            institution={application.volunteerInstitution ?? volunteerDetail?.institution}
            institutionBranch={application.volunteerInstitutionBranch ?? volunteerDetail?.institutionBranch}
            degreeProgram={application.degreeProgram ?? volunteerDetail?.degreeProgram}
            dob={application.dob ?? volunteerDetail?.dob}
            gender={application.gender ?? volunteerDetail?.gender}
            idDocType={application.idDocType ?? volunteerDetail?.idDocType}
            idDocNumber={application.idDocNumber ?? volunteerDetail?.idDocNumber}
            volunteerStatus={application.volunteerStatus ?? volunteerDetail?.status}
            emergencyContact={application.emergencyContact ?? volunteerDetail?.emergencyContact}
            guardianName={application.guardianName ?? volunteerDetail?.guardianName}
            guardianContact={application.guardianContact ?? volunteerDetail?.guardianContact}
            profilePictureUrl={application.profilePictureUrl ?? volunteerDetail?.profilePictureUrl}
            chapterName={application.chapterName ?? volunteerDetail?.chapterName}
            statusBadge={{
              label: isPending ? "pending review" : application.status,
              className: statusBadgeClass,
            }}
            extraMeta={
              <div>
                <span className="text-[var(--ink-3)] block text-[var(--text-2xs)] font-semibold">
                  Applied Timestamp
                </span>
                <span className="font-medium text-[var(--ink)]">
                  {new Date(application.appliedAt).toLocaleDateString("en-PK", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </div>
            }
          />

          {/* Sub-Tabs: Application & Responses vs Prior Engagement */}
          <div className="border-b border-[var(--line)] flex gap-5 text-xs font-bold" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "responses"}
              className={`pb-2 border-b-2 cursor-pointer ${
                activeTab === "responses"
                  ? "border-[var(--brand)] text-[var(--ink)]"
                  : "border-transparent text-[var(--ink-3)] hover:text-[var(--ink-2)]"
              }`}
              onClick={() => setActiveTab("responses")}
            >
              Application &amp; Responses
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "engagement"}
              className={`pb-2 border-b-2 cursor-pointer flex items-center gap-1.5 ${
                activeTab === "engagement"
                  ? "border-[var(--brand)] text-[var(--ink)]"
                  : "border-transparent text-[var(--ink-3)] hover:text-[var(--ink-2)]"
              }`}
              onClick={() => setActiveTab("engagement")}
            >
              <span>Prior Engagement</span>
              {volunteerDetail && (
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--surface-sunken)] text-[var(--ink-2)] border border-[var(--line)]">
                  {volunteerDetail.participations.length + priorApplications.length}
                </span>
              )}
            </button>
          </div>

          {activeTab === "responses" && (
            <div className="space-y-3" role="tabpanel">
              <div className="text-xs font-bold text-[var(--ink-2)]">
                Candidate Submitted Responses
              </div>

              {answerRows.length > 0 ? (
                answerRows.map((row, idx) => (
                  <div key={row.key} className="p-3.5 rounded-lg bg-white border border-[var(--line)] shadow-sm space-y-1">
                    <div className="text-xs font-semibold text-[var(--ink-3)]">
                      Q{idx + 1}: {row.label}
                    </div>
                    <div className="text-sm font-medium text-[var(--ink)] bg-[var(--bg-page)] p-2.5 rounded border border-[var(--line-subtle)]">
                      {row.value}
                    </div>
                  </div>
                ))
              ) : (
                <div className="p-4 rounded-lg bg-white border border-[var(--line)] text-center text-xs text-[var(--ink-3)]">
                  Standard volunteer application responses filed with profile.
                </div>
              )}

              {/* Interactive Document Attachments */}
              {attachmentEntries.length > 0 && (
                <div className="p-3.5 rounded-lg bg-white border border-[var(--line)] shadow-sm space-y-2.5">
                  <div className="text-xs font-semibold text-[var(--ink-3)]">
                    Verified Attachments ({attachmentEntries.length})
                  </div>
                  <div className="space-y-2">
                    {attachmentEntries.map(([fieldId, fileIds]) => {
                      const label = attachmentFieldLabel(fieldId, application.formSnapshot);
                      return (
                        <div key={fieldId} className="p-2.5 rounded-lg bg-[var(--bg-page)] border border-[var(--line-subtle)] space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-[var(--ink)]">📎 {label}</span>
                            <span className="font-mono text-[11px] text-[var(--ink-3)]">
                              {fileIds.length} document(s)
                            </span>
                          </div>

                          {fileIds.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                              {fileIds.map((fileId, idx) => {
                                const url = attachmentUrls[fileId];
                                const errored = attachmentErrors[fileId];
                                const isNonImage = nonImageAttachments[fileId];

                                if (loadingAttachments && !url && !errored) {
                                  return (
                                    <div
                                      key={fileId}
                                      className="h-16 w-24 rounded-lg bg-[var(--surface-sunken)] animate-pulse border border-[var(--line)]"
                                    />
                                  );
                                }

                                if (errored || !url) {
                                  return (
                                    <span key={fileId} className="text-xs text-[var(--ink-3)]">
                                      Unable to load attachment {idx + 1}.
                                    </span>
                                  );
                                }

                                return (
                                  <div key={fileId} className="flex items-center gap-2">
                                    {!isNonImage && (
                                      <button
                                        type="button"
                                        aria-label={`Preview ${label} ${idx + 1}`}
                                        onClick={() => setLightboxUrl(url)}
                                        className="w-16 h-16 rounded-lg overflow-hidden border border-[var(--line)] hover:border-[var(--ink)] p-0 bg-white cursor-zoom-in transition-colors"
                                      >
                                        <img
                                          src={url}
                                          alt={`${label} ${idx + 1}`}
                                          onError={() =>
                                            setNonImageAttachments((prev) => ({ ...prev, [fileId]: true }))
                                          }
                                          className="w-full h-full object-cover block"
                                        />
                                      </button>
                                    )}
                                    <a
                                      href={url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="btn btn-secondary btn-xs"
                                    >
                                      Open {fileIds.length > 1 ? `File ${idx + 1}` : "Attachment"}
                                    </a>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === "engagement" && (
            <div className="space-y-4" role="tabpanel">
              {loadingDetail ? (
                <div className="space-y-2.5">
                  <div className="h-16 rounded-xl bg-[var(--surface-sunken)] animate-pulse border border-[var(--line)]" />
                  <div className="h-24 rounded-xl bg-[var(--surface-sunken)] animate-pulse border border-[var(--line)]" />
                </div>
              ) : detailError ? (
                <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {detailError}
                </div>
              ) : volunteerDetail ? (
                <>
                  {/* Telemetry Strip */}
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="vol-stat-box">
                      <span className="text-[10px] font-bold text-[var(--ink-3)] block">Accredited Hours</span>
                      <span className="font-mono text-lg font-bold text-[var(--ink)]">{totalVerifiedHours} hrs</span>
                    </div>
                    <div className="vol-stat-box">
                      <span className="text-[10px] font-bold text-[var(--ink-3)] block">Drives Enrolled</span>
                      <span className="font-mono text-lg font-bold text-[var(--ink)]">
                        {volunteerDetail.participations.length}
                      </span>
                    </div>
                    <div className="vol-stat-box">
                      <span className="text-[10px] font-bold text-[var(--ink-3)] block">Past Applications</span>
                      <span className="font-mono text-lg font-bold text-[var(--ink)]">{priorApplications.length}</span>
                    </div>
                  </div>

                  {/* Past Applications */}
                  <div className="space-y-2">
                    <div className="text-xs font-bold text-[var(--ink-2)]">
                      Past Applications ({priorApplications.length})
                    </div>
                    {priorApplications.length > 0 ? (
                      priorApplications.map((past) => (
                        <div
                          key={past.id}
                          className="flex items-center justify-between gap-2 p-3 rounded-lg bg-white border border-[var(--line)] shadow-sm text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-[var(--ink)] truncate">{past.opportunityName}</div>
                            <div className="text-[var(--ink-3)] mt-0.5">
                              Applied {new Date(past.appliedAt).toLocaleDateString("en-PK", {
                                day: "2-digit",
                                month: "short",
                                year: "numeric",
                              })}
                            </div>
                          </div>
                          <span
                            className={`badge shrink-0 ${
                              past.status === "selected"
                                ? "badge-pos"
                                : past.status === "waitlisted"
                                ? "badge-prog"
                                : past.status === "rejected"
                                ? "badge-neg"
                                : "badge-pend"
                            }`}
                          >
                            {past.status}
                          </span>
                        </div>
                      ))
                    ) : (
                      <p className="text-xs text-[var(--ink-3)] p-3 rounded-lg bg-white border border-[var(--line)] text-center">
                        No prior applications in this organization.
                      </p>
                    )}
                  </div>

                  {/* Shift Logs */}
                  <div className="space-y-2">
                    <div className="text-xs font-bold text-[var(--ink-2)]">
                      Shift &amp; Hours History ({volunteerDetail.activity.length})
                    </div>
                    {volunteerDetail.activity.length > 0 ? (
                      volunteerDetail.activity.map((act) => (
                        <div
                          key={act.id}
                          className="p-3 rounded-lg bg-white border border-[var(--line)] shadow-sm text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-[var(--ink)]">{act.opportunityName}</span>
                            <span className={`badge ${act.verificationStatus === "verified" ? "badge-pos" : act.verificationStatus === "rejected" ? "badge-neg" : "badge-pend"}`}>
                              {act.verificationStatus}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[var(--ink-2)]">
                            <span>{act.activityDate} · {act.role ?? "Volunteer"}</span>
                            <span className="font-mono font-semibold">
                              {act.hoursVerified ?? act.hoursSubmitted} hrs
                            </span>
                          </div>
                        </div>
                      ))
                    ) : (
                      <p className="text-xs text-[var(--ink-3)] p-3 rounded-lg bg-white border border-[var(--line)] text-center">
                        No prior shift logs recorded yet.
                      </p>
                    )}
                  </div>
                </>
              ) : (
                <p className="text-xs text-[var(--ink-3)] p-4 text-center">
                  Prior engagement data is unavailable.
                </p>
              )}
            </div>
          )}
        </div>

        {activeError && (
          <div
            role="alert"
            className="mx-5 mb-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
          >
            {activeError}
          </div>
        )}

        {/* Drawer Footer Decision Bar */}
        <div className="drawer-footer">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onClose}
            disabled={submitting}
          >
            Close
          </button>

          {canTriage && (
            <div className="flex items-center gap-2">
              {isPending || reconsidering ? (
                <>
                  {(["rejected", "waitlisted", "selected"] as const).map((decision) => {
                    const meta = DECISION_META[decision];
                    const loading = pending === decision;
                    return (
                      <button
                        key={decision}
                        type="button"
                        className={`btn ${meta.variant} btn-sm`}
                        onClick={() => handleDecision(decision)}
                        disabled={submitting}
                        aria-busy={loading || undefined}
                      >
                        {loading ? (
                          <>
                            <span className="btn-spinner" aria-hidden="true" />
                            {meta.loadingLabel}
                          </>
                        ) : (
                          meta.label
                        )}
                      </button>
                    );
                  })}
                  {reconsidering && !isPending && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setReconsideringFor(null)}
                      disabled={submitting}
                    >
                      Cancel
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setReconsideringFor(application.id)}
                >
                  Reconsider
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {lightboxUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Attachment preview"
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-[100] bg-black/80 flex items-center justify-center p-4"
        >
          <button
            type="button"
            aria-label="Close preview"
            onClick={() => setLightboxUrl(null)}
            className="absolute top-4 right-4 text-white bg-black/50 hover:bg-black/70 rounded-full p-2 cursor-pointer"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
          <img
            src={lightboxUrl}
            alt="Full-size attachment preview"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[85vh] rounded-xl object-contain shadow-2xl"
          />
        </div>
      )}
    </>
  );
}
