"use client";

import { useState } from "react";
import Link from "next/link";
import {
  listOpportunities,
  getOpportunityDetail,
  updateOpportunity,
  type OpportunitySummary,
  type OpportunityDetail,
} from "@/lib/youthRepublicFunctions";
import useSWR from "swr";
import { useSelectedOrg, useShellAccessToken, useShellStaffToken } from "@/components/shell/AppShell";
import { CreateOpportunityForm } from "@/components/youth-republic/CreateOpportunityForm";
import { ImpactStatsModal } from "@/components/youth-republic/ImpactStatsModal";
import { Select, type SelectOption } from "@/components/ui/Select";
import { useToast } from "@/components/shell/ToastContext";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { LoadingButton } from "@/components/ui/LoadingButton";
import { CardGridSkeleton } from "@/components/ui/skeletons";
import { useStaffPermissions } from "@/components/shell/useStaffPermissions";
import { AccessDeniedGate } from "@/components/shell/AccessDeniedGate";
import { youthRepublicDriveUrl } from "@/lib/youthRepublicPublicUrl";

type EditTarget = NonNullable<
  React.ComponentProps<typeof CreateOpportunityForm>["initialOpportunity"]
>;

const TYPE_FILTER_OPTIONS: SelectOption[] = [
  { value: "all", label: "All Types" },
  { value: "community", label: "Community" },
  { value: "education", label: "Education" },
  { value: "environment", label: "Environment" },
  { value: "health", label: "Health" },
];

const TYPE_LABELS: Record<string, string> = {
  community: "Community",
  education: "Education",
  environment: "Environment",
  health: "Health",
};

const STATUS_OPTIONS: SelectOption[] = [
  { value: "all", label: "All Statuses" },
  { value: "open", label: "Applications open" },
  { value: "closed", label: "Applications closed" },
  { value: "in_progress", label: "In Progress" },
  { value: "coming_soon", label: "Coming Soon" },
  { value: "completed", label: "Completed" },
  { value: "draft", label: "Draft" },
  { value: "archived", label: "Archived" },
];

function fmtDateRange(start: string | null, end: string | null): string | null {
  if (!start && !end) return null;
  const opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" };
  const s = start ? new Date(start).toLocaleDateString("en-GB", opts) : null;
  const e = end ? new Date(end).toLocaleDateString("en-GB", opts) : null;
  if (s && e) return `${s} – ${e}`;
  if (s) return `${s} – ongoing`;
  return e;
}

// The top-right pill is the *lifecycle / application* status; the brand-gold
// LIVE tag on the title separately marks a drive that is running now.
// An in-progress drive can still have applications open or closed, so the two
// are independent. Coming-soon / completed / archived always imply closed
// applications, so their pill is just the lifecycle label.
function cardStatus(
  opp: OpportunitySummary,
  archived: boolean,
): { pill: { label: string; cls: string }; running: boolean } {
  if (archived) return { pill: { label: "Archived", cls: "badge-neu" }, running: false };
  if (opp.computedStatus === "draft") return { pill: { label: "Draft", cls: "badge-draft" }, running: false };

  const deadlinePassed = opp.applicationDeadline
    ? new Date(opp.applicationDeadline).getTime() < Date.now()
    : false;

  switch (opp.computedStatus) {
    case "completed":
      return { pill: { label: "Completed", cls: "badge-comp" }, running: false };
    case "coming_soon":
      return { pill: { label: "Coming Soon", cls: "badge-pend" }, running: false };
    case "closed":
      return { pill: { label: "Closed", cls: "badge-neu" }, running: false };
    case "in_progress":
      return {
        pill: deadlinePassed
          ? { label: "Closed", cls: "badge-neu" }
          : { label: "Open", cls: "badge-pos" },
        running: true,
      };
    case "open":
    default:
      return {
        pill: deadlinePassed
          ? { label: "Closed", cls: "badge-neu" }
          : { label: "Open", cls: "badge-pos" },
        running: false,
      };
  }
}

// A draft can only be published once Step 1 is complete and Step 2 has at
// least one application question. Returns the list of what's still missing.
function publishBlockers(d: OpportunityDetail): string[] {
  const missing: string[] = [];
  if (!d.name?.trim()) missing.push("a drive name");
  if (!d.isOnline && !d.city?.trim() && !d.location?.trim()) missing.push("a city");
  if (!d.applicationOpenAt) missing.push("an applications-open date");
  if (!d.applicationDeadline) missing.push("an application deadline");
  if (!d.activityStartAt) missing.push("a drive start date");
  if (!d.description?.trim()) missing.push("a one-line summary");
  if (!d.about?.trim()) missing.push("the full details");
  if (!d.duties?.length) missing.push("at least one duty");
  if (!d.eligibility?.length) missing.push("at least one eligibility requirement");
  if (!d.whatToBring?.length) missing.push("at least one what-to-bring item");
  if (!d.applicationForm?.fields?.length) missing.push("at least one application question (Step 2)");
  return missing;
}

function drivesLoadErrorMessage(err: unknown): string {
  return err instanceof Error ? `Could not load drives: ${err.message}` : "Could not load drives.";
}

export default function YouthRepublicDrivesPage() {
  const organizationId = useSelectedOrg();
  const accessToken = useShellAccessToken();
  const { showToast } = useToast();
  const confirm = useConfirm();
  const staffToken = useShellStaffToken();
  const perms = useStaffPermissions();
  const [busy, setBusy] = useState<{ id: string; action: "archive" | "delete" } | null>(null);

  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [statsTarget, setStatsTarget] = useState<OpportunitySummary | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [editTarget, setEditTarget] = useState<EditTarget | null>(null);
  const [openingEditorId, setOpeningEditorId] = useState<string | null>(null);
  const [publishingId, setPublishingId] = useState<string | null>(null);

  // Cached by org, so coming back to this tab renders the previous list
  // immediately and revalidates underneath instead of flashing a skeleton.
  const {
    data,
    error: drivesError,
    isLoading,
    mutate,
  } = useSWR(
    organizationId && staffToken && perms.canViewDrives ? ["listOpportunities", organizationId] : null,
    async () => {
      const result = await listOpportunities({ organizationId: organizationId! }, staffToken!);
      return result.opportunities.filter((o) => o.computedStatus !== "deleted");
    },
    {
      shouldRetryOnError: false,
      revalidateOnFocus: false,
      onError: (err) => showToast(drivesLoadErrorMessage(err), "error"),
    },
  );
  // A failed fetch leaves `data` unset. Defaulting it to [] made the empty
  // board look like a successful "no drives yet" result.
  const opportunities = data ?? [];
  const loadFailed = data === undefined && drivesError != null;
  const loading = isLoading;
  const load = mutate;

  async function openEditor(oppId: string) {
    if (!staffToken) return;
    setOpeningEditorId(oppId);
    try {
      const d = await getOpportunityDetail({ opportunityId: oppId }, staffToken);
      const summary = opportunities.find((o) => o.id === oppId);
      setEditTarget({
        id: d.id,
        chapterId: d.chapterId ?? undefined,
        name: d.name,
        type: d.type,
        coverImageUrl: d.coverImageUrl ?? summary?.coverImageUrl ?? undefined,
        description: d.description ?? undefined,
        location: d.location ?? undefined,
        city: d.city ?? undefined,
        venue: d.venue ?? undefined,
        isOnline: d.isOnline,
        capacity: d.capacity ?? undefined,
        applicationOpenAt: d.applicationOpenAt ?? undefined,
        applicationDeadline: d.applicationDeadline ?? undefined,
        activityStartAt: d.activityStartAt ?? undefined,
        activityEndAt: d.activityEndAt ?? undefined,
        about: d.about ?? undefined,
        duties: d.duties,
        eligibility: d.eligibility,
        whatToBring: d.whatToBring,
        applicationForm: d.applicationForm,
        computedStatus: summary?.computedStatus ?? d.computedStatus,
        deactivatedAt: summary?.deactivatedAt ?? null,
      });
    } catch (err) {
      console.error(err);
      showToast(err instanceof Error ? `Could not open drive: ${err.message}` : "Could not open drive.", "error");
    } finally {
      setOpeningEditorId(null);
    }
  }

  async function toggleDeactivated(opp: OpportunitySummary) {
    if (!organizationId || !staffToken) return;
    const archiving = !opp.deactivatedAt;
    if (
      archiving &&
      !(await confirm({
        title: "Archive drive?",
        message: `"${opp.name}" will be hidden from volunteers immediately.`,
        confirmLabel: "Archive",
        tone: "danger",
      }))
    ) {
      return;
    }
    setBusy({ id: opp.id, action: "archive" });
    try {
      await updateOpportunity(
        { opportunityId: opp.id, organizationId, deactivatedAt: archiving ? new Date().toISOString() : null },
        staffToken,
      );
      showToast(archiving ? "Drive archived." : "Drive restored.");
      await load();
    } catch (err) {
      console.error(err);
      showToast(err instanceof Error ? `Failed: ${err.message}` : "Action failed.", "error");
    } finally {
      setBusy(null);
    }
  }

  async function handleDeleteOpportunity(opp: OpportunitySummary) {
    if (!organizationId || !staffToken) return;
    if (
      !(await confirm({
        title: "Delete drive permanently?",
        message: `"${opp.name}" and its data will be removed for good. This cannot be undone.`,
        confirmLabel: "Delete",
        tone: "danger",
      }))
    ) {
      return;
    }
    setBusy({ id: opp.id, action: "delete" });
    try {
      await updateOpportunity(
        { opportunityId: opp.id, organizationId, hardDelete: true },
        staffToken,
      );
      await mutate();
      showToast(`Drive "${opp.name}" deleted.`);
    } catch (err) {
      console.error(err);
      showToast(err instanceof Error ? `Failed to delete: ${err.message}` : "Failed to delete drive.", "error");
    } finally {
      setBusy(null);
    }
  }

  async function copyDriveLink(opportunityId: string) {
    const url = youthRepublicDriveUrl(opportunityId);
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard is unavailable");
      }
      await navigator.clipboard.writeText(url);
      showToast("Drive link copied to clipboard");
    } catch (err) {
      console.error(err);
      showToast("Could not copy the drive link.", "error");
    }
  }

  async function handlePublish(opp: OpportunitySummary) {
    if (!organizationId || !staffToken) return;
    setPublishingId(opp.id);
    try {
      const detail = await getOpportunityDetail({ opportunityId: opp.id }, staffToken);
      const blockers = publishBlockers(detail);
      if (blockers.length > 0) {
        showToast(`Can't publish yet — still needs ${blockers[0]}. Opening the editor…`, "error");
        await openEditor(opp.id);
        return;
      }
      const ok = await confirm({
        title: "Publish this drive?",
        message: `"${opp.name}" will go live on the volunteer noticeboard and start accepting applications.`,
        confirmLabel: "Publish",
      });
      if (!ok) return;
      await updateOpportunity(
        { opportunityId: opp.id, organizationId, statusOverride: "open" },
        staffToken,
      );
      showToast(`"${opp.name}" published.`);
      await load();
    } catch (err) {
      console.error(err);
      showToast(err instanceof Error ? `Failed to publish: ${err.message}` : "Failed to publish drive.", "error");
    } finally {
      setPublishingId(null);
    }
  }

  if (!organizationId) {
    return (
      <AccessDeniedGate
        allowed={perms.canViewDrives}
        sectionName="Drives"
      >
        <div className="panel p-8 text-center">
          <p className="text-[var(--ink-2)] font-medium">Select an organization to see its drives.</p>
        </div>
      </AccessDeniedGate>
    );
  }

  if (isCreating || editTarget) {
    return (
      <AccessDeniedGate
        allowed={perms.canViewDrives}
        sectionName="Drives"
      >
        <div className="space-y-6">
          <button
            type="button"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-2)] hover:text-[var(--ink)] mb-3 bg-transparent border-0 p-0 cursor-pointer transition-colors"
            onClick={() => {
              setIsCreating(false);
              setEditTarget(null);
            }}
          >
            &larr; Back to Drives
          </button>

          {staffToken && (
            <CreateOpportunityForm
              organizationId={organizationId}
              staffToken={staffToken}
              accessToken={accessToken}
              initialOpportunity={editTarget ?? undefined}
              onCreated={() => {
                setIsCreating(false);
                setEditTarget(null);
                load();
              }}
              onCancel={() => {
                setIsCreating(false);
                setEditTarget(null);
              }}
            />
          )}
        </div>
      </AccessDeniedGate>
    );
  }

  const filteredOpportunities = opportunities.filter((opp) => {
    if (typeFilter !== "all" && opp.type?.toLowerCase() !== typeFilter.toLowerCase()) {
      return false;
    }

    if (statusFilter === "all") return true;
    if (statusFilter === "archived") return Boolean(opp.deactivatedAt);
    if (opp.deactivatedAt) return false;
    if (statusFilter === "draft") return opp.computedStatus === "draft";
    if (statusFilter === "completed") return opp.computedStatus === "completed";
    if (statusFilter === "coming_soon") return opp.computedStatus === "coming_soon";
    if (statusFilter === "in_progress") return opp.computedStatus === "in_progress";

    const deadlinePassed = opp.applicationDeadline
      ? new Date(opp.applicationDeadline).getTime() < Date.now()
      : false;

    if (statusFilter === "open") {
      return (opp.computedStatus === "open" || opp.computedStatus === "in_progress") && !deadlinePassed;
    }

    if (statusFilter === "closed") {
      if (opp.computedStatus === "closed") return true;
      if (deadlinePassed && opp.computedStatus !== "draft" && opp.computedStatus !== "completed" && opp.computedStatus !== "coming_soon") {
        return true;
      }
      return false;
    }

    return opp.computedStatus === statusFilter;
  });

  return (
    <AccessDeniedGate
      allowed={perms.canViewDrives}
      sectionName="Drives"
    >
      <div className="space-y-6">
      <div className="page-header">
        <div>
          <h1 className="page-title">Drives Noticeboard</h1>
        </div>
        <div className="page-toolbar flex items-center gap-3">
          <Select
            aria-label="Filter by type"
            value={typeFilter}
            onChange={setTypeFilter}
            options={TYPE_FILTER_OPTIONS}
          />
          <Select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={setStatusFilter}
            options={STATUS_OPTIONS}
          />
          {perms.canCreateDrives && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setIsCreating(true)}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              <span>Create Drive</span>
            </button>
          )}
        </div>
      </div>

      {loading && opportunities.length === 0 ? (
        <CardGridSkeleton header={false} />
      ) : (
        <div className="opp-grid">
          {filteredOpportunities.map((opp) => {
            const cap = opp.capacity ?? null;
            const filled = opp.filledCount;
            const percent = cap && cap > 0 ? Math.min(100, Math.round((filled / cap) * 100)) : 0;
            const dateRange = fmtDateRange(opp.activityStartAt, opp.activityEndAt);
            const archived = Boolean(opp.deactivatedAt);
            const isDraft = opp.computedStatus === "draft";
            const { pill, running } = cardStatus(opp, archived);
            // The public /opportunities/:id page 404s drafts and deactivated
            // drives, so those cards have nothing to share.
            const shareButton = !archived && !isDraft ? (
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={() => void copyDriveLink(opp.id)}
              >
                <span className="icon-svg">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <circle cx="18" cy="5" r="3" />
                    <circle cx="6" cy="12" r="3" />
                    <circle cx="18" cy="19" r="3" />
                    <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                    <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                  </svg>
                </span>
                <span>Share</span>
              </button>
            ) : null;

            return (
              <div key={opp.id} className="opp-card" style={archived ? { opacity: 0.6 } : undefined}>
                <div>
                  <div className="opp-head">
                    <span
                      className={`type-pill ${opp.type}`}
                      style={{
                        fontSize: "0.6875rem",
                        fontWeight: 600,
                        textTransform: "capitalize",
                        letterSpacing: "normal",
                      }}
                    >
                      {TYPE_LABELS[opp.type] ?? opp.type}
                    </span>
                    <span
                      className={`badge ${pill.cls}`}
                      style={{
                        fontSize: "0.6875rem",
                        fontWeight: 600,
                        textTransform: "capitalize",
                        letterSpacing: "normal",
                      }}
                    >
                      {pill.label}
                    </span>
                  </div>

                  <div className="opp-title">
                    <span className="opp-title-text">{opp.name}</span>
                    {running && (
                      <span
                        className="live-pill"
                        style={{
                          display: "inline-block",
                          verticalAlign: "middle",
                          marginLeft: "0.45rem",
                          padding: "0.1rem 0.5rem",
                          borderRadius: "9999px",
                          backgroundColor: "var(--brand)",
                          color: "var(--on-brand)",
                          fontFamily: "var(--font-body, system-ui, -apple-system, sans-serif)",
                          fontSize: "0.6875rem",
                          fontWeight: 700,
                          letterSpacing: "0.02em",
                          textTransform: "none",
                          lineHeight: "1.25",
                          whiteSpace: "nowrap",
                        }}
                        title="Drive in progress"
                      >
                        Live
                      </span>
                    )}
                  </div>

                  {!archived && !isDraft && cap != null && (
                    <div className="opp-capacity">
                      <div className="opp-capacity-label">
                        Capacity: {`${filled} / ${cap}`}
                      </div>
                      <div className="opp-capacity-bar" aria-hidden="true">
                        <div className="opp-capacity-fill" style={{ width: `${percent}%` }} />
                      </div>
                    </div>
                  )}

                  <div className="opp-meta-row">
                    <div className="opp-meta-item">
                      <span className="icon-svg">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                          <circle cx="12" cy="10" r="3" />
                        </svg>
                      </span>
                      <span>{opp.online ? "Online" : (opp.city || "Lahore")}</span>
                    </div>
                    <div className="opp-meta-item">
                      <span className="icon-svg">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                          <line x1="16" y1="2" x2="16" y2="6" />
                          <line x1="8" y1="2" x2="8" y2="6" />
                          <line x1="3" y1="10" x2="21" y2="10" />
                        </svg>
                      </span>
                      <span>{dateRange ? `Starts: ${dateRange}` : "Starts: Rolling"}</span>
                    </div>
                  </div>
                </div>

                <div className="opp-footer">
                  {!archived && isDraft && (
                    <div className="opp-draft-note">Not published yet</div>
                  )}

                  <div className="opp-card-actions">
                    {archived ? (
                      <>
                        {perms.hasChapterPermission("opportunities:write", opp.chapterId) && (
                          <LoadingButton
                            className="btn btn-secondary btn-xs"
                            disabled={busy?.id === opp.id}
                            loading={busy?.id === opp.id && busy.action === "archive"}
                            loadingText="Restoring…"
                            onClick={() => toggleDeactivated(opp)}
                          >
                            Restore
                          </LoadingButton>
                        )}
                        {perms.hasChapterPermission("opportunities:write", opp.chapterId) && (
                          <LoadingButton
                            className="btn btn-danger btn-xs"
                            disabled={busy?.id === opp.id}
                            loading={busy?.id === opp.id && busy.action === "delete"}
                            loadingText="Deleting…"
                            onClick={() => handleDeleteOpportunity(opp)}
                          >
                            Delete
                          </LoadingButton>
                        )}
                      </>
                    ) : (
                      <>
                        {perms.hasChapterPermission("opportunities:write", opp.chapterId) && (
                          <LoadingButton
                            className="btn btn-secondary btn-xs"
                            disabled={openingEditorId !== null}
                            loading={openingEditorId === opp.id}
                            loadingText="Opening…"
                            onClick={() => openEditor(opp.id)}
                          >
                            <span className="icon-svg">
                              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                                <path d="M12 20h9" />
                                <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                              </svg>
                            </span>
                            <span>Edit</span>
                          </LoadingButton>
                        )}

                        {shareButton}

                        {isDraft ? (
                          perms.canPublishDrives && (
                            <LoadingButton
                              className="btn btn-dark btn-xs"
                              disabled={publishingId !== null || openingEditorId !== null}
                              loading={publishingId === opp.id}
                              loadingText="Publishing…"
                              onClick={() => handlePublish(opp)}
                            >
                              <span className="icon-svg">
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                  <path d="M22 2 11 13" />
                                  <path d="M22 2 15 22l-4-9-9-4 20-7z" />
                                </svg>
                              </span>
                              <span>Publish drive</span>
                            </LoadingButton>
                          )
                        ) : opp.computedStatus === "completed" ? (
                          (perms.canCreateDrives || perms.canManageTeam) && (
                            <button
                              type="button"
                              className="btn btn-dark btn-xs"
                              onClick={() => setStatsTarget(opp)}
                            >
                              <span className="icon-svg">
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                  <path d="M12 20V10" />
                                  <path d="M18 20V4" />
                                  <path d="M6 20v-4" />
                                </svg>
                              </span>
                              <span>Impact & Stats</span>
                            </button>
                          )
                        ) : (
                          perms.canViewApplications && (
                            <Link
                              href={`/youth-republic/applications?opportunityId=${opp.id}`}
                              className="btn btn-dark btn-xs"
                            >
                              <span className="icon-svg">
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                                  <circle cx="12" cy="12" r="3" />
                                </svg>
                              </span>
                              <span>View Applicants</span>
                            </Link>
                          )
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {!loading && loadFailed && (
        <div className="panel p-8 text-center" role="alert">
          <p className="text-sm text-[var(--ink-2)]">{drivesLoadErrorMessage(drivesError)}</p>
          <button type="button" className="btn btn-secondary btn-sm mt-4" onClick={() => void load()}>
            Retry
          </button>
        </div>
      )}

      {!loading && !loadFailed && filteredOpportunities.length === 0 && (
        <div className="panel p-8 text-center">
          <p className="text-sm text-[var(--ink-2)]">
            {opportunities.length === 0
              ? perms.canCreateDrives
                ? "No drives yet. Use “Create Drive” to add one — it will appear on the volunteer noticeboard immediately."
                : "No drives yet."
              : "No drives match the selected status filter."}
          </p>
        </div>
      )}

      {/* Impact & Stats Modal */}
      {staffToken && (
        <ImpactStatsModal
          isOpen={Boolean(statsTarget)}
          onClose={() => setStatsTarget(null)}
          opportunity={statsTarget}
          organizationId={organizationId}
          staffToken={staffToken}
          onSaved={load}
        />
      )}
    </div>
    </AccessDeniedGate>
  );
}
