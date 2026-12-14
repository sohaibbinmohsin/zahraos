"use client";

import { useState, useEffect } from "react";
import {
  getAttachment,
  getVolunteerDetail,
  type ActivityListRow,
  type VerifyHoursPayload,
  type VolunteerDetail,
} from "@/lib/youthRepublicFunctions";
import { LoadingButton } from "@/components/ui/LoadingButton";
import { CandidateProfileCard } from "@/components/youth-republic/CandidateProfileCard";

interface AdjustHoursDrawerProps {
  activityRow: ActivityListRow | null;
  isOpen: boolean;
  onClose: () => void;
  onSave: (payload: Omit<VerifyHoursPayload, "approvalGrant">) => Promise<void>;
  canApprove?: boolean;
  organizationId?: string | null;
  staffToken?: string | null;
}

export function AdjustHoursDrawer({
  activityRow,
  isOpen,
  onClose,
  onSave,
  canApprove = true,
  organizationId = null,
  staffToken = null,
}: AdjustHoursDrawerProps) {
  const [hoursAssigned, setHoursAssigned] = useState<number>(6.0);
  const [decision, setDecision] = useState<"verified" | "rejected">("verified");
  const [adminNotes, setAdminNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [photoUrls, setPhotoUrls] = useState<Array<{ id: string; url: string }>>([]);
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [volunteerDetail, setVolunteerDetail] = useState<VolunteerDetail | null>(null);
  const [loadingVerifiedHistory, setLoadingVerifiedHistory] = useState(false);
  const [verifiedFilter, setVerifiedFilter] = useState<"all" | "matching">("all");

  useEffect(() => {
    if (activityRow) {
      setHoursAssigned(activityRow.hoursVerified ?? activityRow.hoursSubmitted ?? 6.0);
      setDecision(activityRow.verificationStatus === "rejected" ? "rejected" : "verified");
      setAdminNotes(activityRow.adminNotes ?? "");
      setLightboxUrl(null);
      setVerifiedFilter("all");
    }
  }, [activityRow]);

  useEffect(() => {
    const volId = activityRow?.volunteerId ?? null;
    if (!isOpen || !organizationId || !staffToken || !volId) {
      setVolunteerDetail(null);
      setLoadingVerifiedHistory(false);
      return;
    }
    let cancelled = false;
    setLoadingVerifiedHistory(true);
    setVolunteerDetail(null);
    const req = typeof getVolunteerDetail === "function"
      ? getVolunteerDetail({ organizationId, volunteerId: volId }, staffToken)
      : undefined;
    if (!req || typeof req.then !== "function") {
      setLoadingVerifiedHistory(false);
      return;
    }
    req
      .then((detail) => {
        if (cancelled) return;
        setVolunteerDetail(detail ?? null);
        setLoadingVerifiedHistory(false);
      })
      .catch(() => {
        if (cancelled) return;
        setLoadingVerifiedHistory(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, organizationId, staffToken, activityRow?.volunteerId]);

  useEffect(() => {
    const ids = activityRow?.photoAttachmentIds ?? [];
    if (!isOpen || !staffToken || ids.length === 0) {
      setPhotoUrls([]);
      setLoadingPhotos(false);
      return;
    }
    let cancelled = false;
    setLoadingPhotos(true);
    Promise.all(
      ids.map(async (id) => {
        try {
          const { url } = await getAttachment({ attachmentId: id }, staffToken);
          return { id, url };
        } catch {
          return null;
        }
      }),
    ).then((results) => {
      if (cancelled) return;
      setPhotoUrls(results.filter((r): r is { id: string; url: string } => r !== null));
      setLoadingPhotos(false);
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, activityRow, staffToken]);

  useEffect(() => {
    if (!lightboxUrl) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setLightboxUrl(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxUrl]);

  if (!isOpen || !activityRow) return null;

  const originalHours = activityRow.hoursSubmitted;
  const delta = Number((hoursAssigned - originalHours).toFixed(1));

  const verifiedHistory = (volunteerDetail?.activity ?? [])
    .filter((a) => a.verificationStatus === "verified" && a.id !== activityRow.id)
    .map((a) => {
      const sameDrive = a.opportunityName === activityRow.opportunityName;
      const sameDate = a.activityDate === activityRow.activityDate;
      return { ...a, sameDrive, sameDate, isMatch: sameDrive || sameDate };
    })
    .sort((a, b) => Number(b.isMatch) - Number(a.isMatch) || b.activityDate.localeCompare(a.activityDate));

  const matchingCount = verifiedHistory.filter((a) => a.isMatch).length;
  const displayedVerified = verifiedFilter === "matching"
    ? verifiedHistory.filter((a) => a.isMatch)
    : verifiedHistory;

  function stepHours(step: number) {
    setHoursAssigned((prev) => Math.max(0.5, Math.min(24, Number((prev + step).toFixed(1)))));
  }

  function setPreset(val: number) {
    if (val === 0.5) {
      setHoursAssigned(Number((originalHours * 0.5).toFixed(1)));
    } else if (val < 0) {
      setHoursAssigned(Math.max(0.5, Number((originalHours + val).toFixed(1))));
    } else {
      setHoursAssigned(val);
    }
  }

  async function handleConfirm() {
    if (!activityRow) return;
    setSubmitting(true);
    try {
      await onSave({
        activityHoursId: activityRow.id,
        decision,
        hoursVerified: decision === "verified" ? hoursAssigned : 0,
        rejectionReason: decision === "rejected" ? adminNotes.trim() || undefined : undefined,
      });
      onClose();
    } catch (err) {
      console.error(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <div className="drawer-backdrop open" onClick={onClose} />
      <div className="drawer open" role="dialog" aria-modal="true" aria-labelledby="adjust-drawer-title">
        {/* Drawer Header */}
        <div className="drawer-header">
          <div>
            <div id="adjust-drawer-title" className="drawer-title">
              Adjust &amp; Accredit Volunteer Hours
            </div>
            <div className="text-xs text-[var(--ink-2)] mt-0.5">
              Shift ID: <span className="font-mono">{activityRow.id.slice(0, 8)}</span>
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
            name={activityRow.volunteerName}
            volunteerCode={activityRow.volunteerCode ?? volunteerDetail?.volunteerCode}
            email={activityRow.volunteerEmail ?? volunteerDetail?.email}
            phone={activityRow.volunteerPhone ?? volunteerDetail?.phone}
            city={activityRow.volunteerCity ?? volunteerDetail?.city}
            province={activityRow.volunteerProvince ?? volunteerDetail?.province}
            institution={activityRow.volunteerInstitution ?? volunteerDetail?.institution}
            institutionBranch={activityRow.volunteerInstitutionBranch ?? volunteerDetail?.institutionBranch}
            degreeProgram={activityRow.degreeProgram ?? volunteerDetail?.degreeProgram}
            dob={activityRow.dob ?? volunteerDetail?.dob}
            gender={activityRow.gender ?? volunteerDetail?.gender}
            idDocType={activityRow.idDocType ?? volunteerDetail?.idDocType}
            idDocNumber={activityRow.idDocNumber ?? volunteerDetail?.idDocNumber}
            volunteerStatus={activityRow.volunteerStatus ?? volunteerDetail?.status}
            emergencyContact={activityRow.emergencyContact ?? volunteerDetail?.emergencyContact}
            guardianName={activityRow.guardianName ?? volunteerDetail?.guardianName}
            guardianContact={activityRow.guardianContact ?? volunteerDetail?.guardianContact}
            profilePictureUrl={activityRow.profilePictureUrl ?? volunteerDetail?.profilePictureUrl}
            chapterName={activityRow.chapterName ?? volunteerDetail?.chapterName}
            extraMeta={
              <div>
                <span className="text-[var(--ink-3)] block text-[var(--text-2xs)] font-semibold">
                  Claimed Hours
                </span>
                <span className="font-mono text-sm font-bold text-[var(--ink)]">
                  {originalHours.toFixed(1)} hrs
                </span>
              </div>
            }
          />

          {/* Shift Context Card */}
          <div className="p-4 rounded-xl bg-white border border-[var(--line)] shadow-sm space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="sm:col-span-2">
                <span className="text-[var(--ink-3)] block text-[10px] font-semibold">Opportunity / Drive</span>
                <span className="font-semibold text-[var(--ink)]">{activityRow.opportunityName}</span>
              </div>
              <div>
                <span className="text-[var(--ink-3)] block text-[10px] font-semibold">Shift Date &amp; Role</span>
                <span className="font-mono text-[var(--ink-2)]">{activityRow.activityDate}</span>
                <span className="text-[var(--ink-3)]"> · {activityRow.role ?? "Drive Volunteer"}</span>
              </div>
            </div>

            {activityRow.note && (
              <div className="pt-3 border-t border-[var(--line-subtle)] text-xs">
                <span className="text-[var(--ink-3)] block text-[10px] font-semibold mb-1">Volunteer Note</span>
                <p className="text-[var(--ink-2)] m-0 leading-relaxed">{activityRow.note}</p>
              </div>
            )}

            {((activityRow.photoAttachmentIds?.length ?? 0) > 0) && (
              <div className="pt-3 border-t border-[var(--line-subtle)]">
                <span className="text-[var(--ink-3)] block text-[10px] font-semibold mb-2">
                  Submitted Shift Photo
                </span>
                {loadingPhotos ? (
                  <div className="w-20 h-20 rounded-xl bg-[var(--surface-sunken)] animate-pulse border border-[var(--line)]" />
                ) : photoUrls.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {photoUrls.map((photo) => (
                      <button
                        key={photo.id}
                        type="button"
                        aria-label="View submitted shift photo"
                        onClick={() => setLightboxUrl(photo.url)}
                        className="w-20 h-20 rounded-xl overflow-hidden border border-[var(--line)] hover:border-[var(--ink)] p-0 bg-[var(--surface-sunken)] cursor-zoom-in transition-colors"
                      >
                        <img
                          src={photo.url}
                          alt="Submitted shift photo"
                          className="w-full h-full object-cover block"
                        />
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[var(--ink-3)] m-0">Unable to load shift photo.</p>
                )}
              </div>
            )}
          </div>

          {/* Previously Verified Hours (Duplicate Check) */}
          {(loadingVerifiedHistory || verifiedHistory.length > 0) && (
            <div className="p-4 rounded-xl bg-white border border-[var(--line)] shadow-sm space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <div className="text-xs font-bold text-[var(--ink)]">
                    Previously Verified Hours ({verifiedHistory.length})
                  </div>
                  <div className="text-[11px] text-[var(--ink-3)]">
                    Check for duplicate logs before accrediting this shift.
                  </div>
                </div>
                {matchingCount > 0 && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      className={`btn btn-xs ${verifiedFilter === "all" ? "btn-primary" : "btn-secondary"}`}
                      onClick={() => setVerifiedFilter("all")}
                    >
                      All ({verifiedHistory.length})
                    </button>
                    <button
                      type="button"
                      className={`btn btn-xs ${verifiedFilter === "matching" ? "btn-primary" : "btn-secondary"}`}
                      onClick={() => setVerifiedFilter("matching")}
                    >
                      Same Drive/Date ({matchingCount})
                    </button>
                  </div>
                )}
              </div>

              {matchingCount > 0 && (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 font-medium">
                  ⚠️ {matchingCount} verified shift(s) match this drive or date.
                </div>
              )}

              {loadingVerifiedHistory ? (
                <div className="h-14 rounded-lg bg-[var(--surface-sunken)] animate-pulse border border-[var(--line)]" />
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
                  {displayedVerified.map((item) => (
                    <div
                      key={item.id}
                      className={`p-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                        item.isMatch
                          ? "bg-amber-50/70 border-amber-200"
                          : "bg-[var(--bg-page)] border-[var(--line-subtle)]"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--ink)] truncate">{item.opportunityName}</div>
                        <div className="text-[11px] text-[var(--ink-2)] flex items-center gap-1.5 flex-wrap mt-0.5">
                          <span className="font-mono">{item.activityDate}</span>
                          {item.sameDrive && (
                            <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 font-semibold text-[10px]">
                              Same Drive
                            </span>
                          )}
                          {item.sameDate && (
                            <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 font-semibold text-[10px]">
                              Same Date
                            </span>
                          )}
                        </div>
                      </div>
                      <span className="font-mono font-bold text-emerald-700 shrink-0">
                        {(item.hoursVerified ?? item.hoursSubmitted).toFixed(1)} hrs
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Decision Mode Selection */}
          <div className="grid grid-cols-2 gap-3">
            <div
              className={`decision-mode-card ${decision === "verified" ? "active" : ""}`}
              onClick={() => setDecision("verified")}
            >
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full border border-emerald-600 bg-emerald-100 flex items-center justify-center">
                  {decision === "verified" && <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />}
                </span>
                <span className="font-bold text-xs text-emerald-900">Approve / Accredit</span>
              </div>
              <div className="text-[11px] text-[var(--ink-2)] mt-1">Issue official student service credit</div>
            </div>

            <div
              className={`decision-mode-card reject-mode ${decision === "rejected" ? "active" : ""}`}
              onClick={() => setDecision("rejected")}
            >
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full border border-red-600 bg-red-100 flex items-center justify-center">
                  {decision === "rejected" && <span className="w-1.5 h-1.5 rounded-full bg-red-600" />}
                </span>
                <span className="font-bold text-xs text-red-900">Reject Shift</span>
              </div>
              <div className="text-[11px] text-[var(--ink-2)] mt-1">Decline unverified attendance</div>
            </div>
          </div>

          {decision === "verified" && (
            <div className="p-4 rounded-xl bg-white border border-[var(--line)] shadow-sm space-y-3">
              <label className="flex items-center justify-between">
                <span className="text-xs font-bold text-[var(--ink)]">
                  Admin Assigned Accredited Hours
                </span>
                <span className="text-xs text-[var(--ink-2)]">
                  Original: <b className="font-mono text-[var(--ink)]">{originalHours.toFixed(1)} hrs</b>
                </span>
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="btn btn-secondary text-lg font-bold px-4"
                  onClick={() => stepHours(-0.5)}
                >
                  −
                </button>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="24"
                  className="form-input text-center font-mono text-xl font-bold py-1.5"
                  value={hoursAssigned}
                  onChange={(e) => setHoursAssigned(Number(e.target.value))}
                />
                <button
                  type="button"
                  className="btn btn-secondary text-lg font-bold px-4"
                  onClick={() => stepHours(0.5)}
                >
                  +
                </button>
              </div>

              {/* Quick Deduction Presets */}
              <div className="flex flex-wrap gap-1.5 pt-1">
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => setPreset(0.5)}
                >
                  50% Half Shift
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => setPreset(-1)}
                >
                  −1.0 Hour
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => setPreset(-2)}
                >
                  −2.0 Hours
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => setHoursAssigned(originalHours)}
                >
                  Reset Claim
                </button>
              </div>

              {/* Deduction Delta Alert */}
              {delta !== 0 && (
                <div className={`p-2.5 rounded-lg text-xs font-medium flex items-center justify-between ${
                  delta < 0 ? "bg-amber-50 border border-amber-200 text-amber-900" : "bg-blue-50 border border-blue-200 text-blue-900"
                }`}>
                  <span>{delta < 0 ? "⚠️ Deduction Applied:" : "ℹ️ Bonus Hours Added:"}</span>
                  <span className="font-mono font-bold">{delta > 0 ? `+${delta}` : delta} Hours</span>
                </div>
              )}
            </div>
          )}

          {/* Admin Note & Preset Chips */}
          <div className="p-4 rounded-xl bg-white border border-[var(--line)] shadow-sm space-y-3">
            <div className="text-xs font-bold text-[var(--ink)]">
              Admin Verification Justification &amp; Notes
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[
                "Supervisor verified headcount on site",
                "Break time deduction (-0.5h)",
                "Late arrival / Early departure",
                "Full shift completed with exemplary conduct",
              ].map((chip, idx) => (
                <button
                  key={idx}
                  type="button"
                  className="reason-chip text-xs"
                  onClick={() => setAdminNotes((prev) => (prev ? `${prev} · ${chip}` : chip))}
                >
                  + {chip}
                </button>
              ))}
            </div>

            <textarea
              rows={3}
              className="form-textarea text-xs"
              placeholder="Enter administrative accreditation notes (recorded in volunteer ledger)..."
              value={adminNotes}
              onChange={(e) => setAdminNotes(e.target.value)}
            />
          </div>
        </div>

        {/* Drawer Footer */}
        <div className="drawer-footer">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onClose}
            disabled={submitting}
          >
            Cancel
          </button>

          {canApprove && (
            <LoadingButton
              className={`btn btn-sm ${decision === "verified" ? "btn-primary" : "btn-danger"}`}
              onClick={handleConfirm}
              loading={submitting}
              loadingText={decision === "verified" ? "Accrediting…" : "Rejecting…"}
            >
              {decision === "verified" ? "Approve & Accredit Hours" : "Reject Shift"}
            </LoadingButton>
          )}
        </div>
      </div>

      {lightboxUrl && (
        <div
          className="fixed inset-0 z-[100] bg-black/85 backdrop-blur-sm flex items-center justify-center p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Submitted shift photo preview"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            aria-label="Close photo preview"
            onClick={(e) => {
              e.stopPropagation();
              setLightboxUrl(null);
            }}
            className="absolute top-4 right-4 w-10 h-10 rounded-full border border-white/25 bg-black/60 text-white inline-flex items-center justify-center cursor-pointer hover:bg-white/20"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
          <img
            src={lightboxUrl}
            alt="Submitted shift photo"
            onClick={(e) => e.stopPropagation()}
            className="max-w-[92vw] max-h-[86vh] w-auto h-auto object-contain rounded-lg shadow-2xl"
          />
        </div>
      )}
    </>
  );
}
