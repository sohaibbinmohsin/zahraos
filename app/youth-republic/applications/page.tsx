"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  listApplications,
  listOpportunities,
  decideApplication,
  getOpportunityDetail,
  type ApplicationListRow,
  type DecideApplicationPayload,
} from "@/lib/youthRepublicFunctions";
import {
  activeChoiceFilters,
  filterableChoiceFields,
  applicationMatchesChoiceFilters,
  type ChoiceFilterSelection,
} from "@/lib/applicationAnswerFilters";
import useSWR from "swr";
import { useSelectedOrg, useShellStaffToken } from "@/components/shell/AppShell";
import { ApplicationReviewDrawer, UNVERIFIED_SELECT_ERROR } from "@/components/youth-republic/ApplicationReviewDrawer";
import { ApplicationAnswerFilterDrawer } from "@/components/youth-republic/ApplicationAnswerFilterDrawer";
import { useToast } from "@/components/shell/ToastContext";
import { Select } from "@/components/ui/Select";
import { ListPageSkeleton } from "@/components/ui/skeletons";
import { useStaffPermissions } from "@/components/shell/useStaffPermissions";
import { AccessDeniedGate } from "@/components/shell/AccessDeniedGate";

// Statuses that still need a triage decision. The backend now emits a single
// "pending_review"; the two legacy values are kept here so older rows still
// render in the "needs a decision" bucket.
const PENDING_STATUSES = ["pending_review", "submitted", "under_review"];

const STATUS_LABEL: Record<string, string> = {
  pending_review: "pending review",
  submitted: "pending review",
  under_review: "pending review",
  selected: "selected",
  waitlisted: "waitlisted",
  rejected: "rejected",
  withdrawn: "withdrawn",
  draft: "draft",
};

const DECISION_META: Record<
  DecideApplicationPayload["decision"],
  { label: string; loadingLabel: string; toast: string; variant: string }
> = {
  selected: { label: "Select", loadingLabel: "Selecting…", toast: "selected", variant: "btn-primary" },
  waitlisted: { label: "Waitlist", loadingLabel: "Waitlisting…", toast: "waitlisted", variant: "btn-secondary" },
  rejected: { label: "Reject", loadingLabel: "Rejecting…", toast: "rejected", variant: "btn-danger" },
  pending_review: {
    label: "Reconsider",
    loadingLabel: "Moving to review…",
    toast: "moved back to pending review",
    variant: "btn-primary",
  },
};

function DecisionButton({
  decision,
  loading,
  disabled,
  onClick,
}: {
  decision: DecideApplicationPayload["decision"];
  loading: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  const meta = DECISION_META[decision];
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`btn ${meta.variant} btn-xs`}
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
}

function ApplicationsContent() {
  const organizationId = useSelectedOrg();
  const searchParams = useSearchParams();
  const opportunityIdParam = searchParams.get("opportunityId");
  const { showToast } = useToast();
  const staffToken = useShellStaffToken();

  // Drawer state
  const [selectedApp, setSelectedApp] = useState<ApplicationListRow | null>(null);

  // Which row + decision is currently being written to the server, so only
  // that button shows a spinner and the rest of the row locks.
  const [busy, setBusy] = useState<{ id: string; decision: DecideApplicationPayload["decision"] } | null>(null);

  // "Reconsider" is a purely local reveal — it opens Select/Waitlist/Reject on
  // an already-decided row. No server call until one of those is clicked.
  const [reconsideringId, setReconsideringId] = useState<string | null>(null);

  // Search & Filter — opens on the triage queue (Pending Review) by default.
  // The drive filter is seeded from a ?opportunityId= deep link when present.
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("pending_review");
  const [driveFilter, setDriveFilter] = useState(opportunityIdParam ?? "all");
  const [offset, setOffset] = useState(0);
  const [answerFilters, setAnswerFilters] = useState<ChoiceFilterSelection>({});
  const [answerFilterOpen, setAnswerFilterOpen] = useState(false);
  const perms = useStaffPermissions();
  const driveSelected = driveFilter !== "all";
  const PAGE_SIZE = 25;

  const hasAnswerFilters = Object.values(answerFilters).some((values) => values.length > 0);
  const FETCH_BATCH_SIZE = 100;

  function changeDrive(next: string) {
    setDriveFilter(next);
    setAnswerFilters({});
    setOffset(0);
    if (next === "all") setAnswerFilterOpen(false);
  }

  function changeStatus(next: string) {
    setStatusFilter(next);
    setOffset(0);
  }

  function setFieldFilter(fieldId: string, values: string[]) {
    setAnswerFilters((current) => {
      const next = { ...current };
      if (values.length === 0) delete next[fieldId];
      else next[fieldId] = values;
      return next;
    });
    setOffset(0);
  }

  useEffect(() => {
    setOffset(0);
  }, [organizationId]);

  useEffect(() => {
    if (searchQuery === debouncedSearch) return;
    const t = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      setOffset(0);
    }, 300);
    return () => clearTimeout(t);
  }, [searchQuery, debouncedSearch]);

  const {
    data: applicationsData,
    isLoading: loading,
    mutate: load,
  } = useSWR(
    organizationId && staffToken && perms.canViewApplications
      ? [
          "listApplications",
          organizationId,
          driveFilter,
          statusFilter,
          debouncedSearch,
          hasAnswerFilters ? "all" : offset,
        ]
      : null,
    async () => {
      const baseParams = {
        organizationId: organizationId!,
        opportunityId: driveFilter !== "all" ? driveFilter : undefined,
        status: statusFilter !== "all" ? statusFilter : undefined,
        search: debouncedSearch || undefined,
      };
      if (!hasAnswerFilters) {
        return await listApplications(
          { ...baseParams, limit: PAGE_SIZE, offset },
          staffToken!,
        );
      }
      const first = await listApplications(
        { ...baseParams, limit: FETCH_BATCH_SIZE, offset: 0 },
        staffToken!,
      );
      const accumulated = [...first.applications];
      let nextOffset = first.applications.length;
      while (accumulated.length < first.total && nextOffset > 0 && accumulated.length === nextOffset) {
        const page = await listApplications(
          { ...baseParams, limit: FETCH_BATCH_SIZE, offset: nextOffset },
          staffToken!,
        );
        if (page.applications.length === 0) break;
        accumulated.push(...page.applications);
        nextOffset += page.applications.length;
      }
      return { ...first, applications: accumulated };
    },
    {
      keepPreviousData: true,
      shouldRetryOnError: false,
      revalidateOnFocus: false,
      onError: (err) =>
        showToast(
          err instanceof Error ? `Could not load applications: ${err.message}` : "Could not load applications.",
          "error",
        ),
    },
  );
  const applications = applicationsData?.applications ?? [];

  const { data: opportunitiesData } = useSWR(
    organizationId && staffToken && perms.canViewDrives
      ? ["applicationsOpportunities", organizationId]
      : null,
    async () => await listOpportunities({ organizationId: organizationId! }, staffToken!),
    { shouldRetryOnError: false, revalidateOnFocus: false },
  );

  // The selected drive's form, so the answer filter lists that drive's
  // single-choice and multiple-choice questions. Cleared with the drive.
  const {
    data: driveDetail,
    error: driveFormError,
    isLoading: driveFormLoading,
  } = useSWR(
    organizationId && staffToken && driveSelected ? ["opportunityForm", organizationId, driveFilter] : null,
    () => getOpportunityDetail({ opportunityId: driveFilter }, staffToken!),
    { shouldRetryOnError: false, revalidateOnFocus: false },
  );

  // Throws on failure so the review drawer can keep itself open; the table
  // rows call it through `void`, relying on the toast for the error.
  // `busy` keeps Select/Waitlist/Reject disabled for this row until the
  // request (including any post-abort reconcile) finishes — prevents double-submits.
  async function handleDecide(applicationId: string, decision: DecideApplicationPayload["decision"]) {
    if (!staffToken || !organizationId) return;
    if (decision === "selected") {
      const target = applications.find((a) => a.id === applicationId);
      if (target && target.volunteerStatus !== "active") {
        showToast(UNVERIFIED_SELECT_ERROR, "error");
        throw new Error(UNVERIFIED_SELECT_ERROR);
      }
    }
    setBusy({ id: applicationId, decision });
    try {
      await decideApplication({ applicationId, decision }, staffToken, { organizationId });
      showToast(`Application ${DECISION_META[decision].toast}.`);
      setReconsideringId(null);
      await load();
    } catch (err) {
      const isUnverified = err instanceof Error && err.message === "volunteer_unverified";
      const message = isUnverified
        ? UNVERIFIED_SELECT_ERROR
        : err instanceof Error
        ? `Could not update application: ${err.message}`
        : "Could not update application.";
      showToast(message, "error");
      throw isUnverified ? new Error(UNVERIFIED_SELECT_ERROR) : err;
    } finally {
      setBusy(null);
    }
  }

  const decideFromRow = (applicationId: string, decision: DecideApplicationPayload["decision"]) => {
    void handleDecide(applicationId, decision).catch(() => {});
  };

  if (!organizationId) {
    return (
      <div className="panel p-8 text-center">
        <p className="text-[var(--ink-2)] font-medium">Select an organization to see its applications.</p>
      </div>
    );
  }

  if (loading && applications.length === 0) {
    return <ListPageSkeleton columns={5} rows={8} filterBar={false} toolbarItems={3} />;
  }

  // Distinct drives for the filter select, preferring all org drives so
  // drives outside the current 25-row page remain selectable.
  const loadedOpportunities = opportunitiesData?.opportunities ?? [];
  const driveOptions = (
    loadedOpportunities.length > 0
      ? loadedOpportunities.map((o) => [o.id, o.name || "Untitled drive"] as [string, string])
      : [
          ...new Map(
            applications
              .filter((a) => a.opportunityId)
              .map((a) => [a.opportunityId, a.opportunityName || "Untitled drive"] as [string, string]),
          ).entries(),
        ]
  ).sort((a, b) => a[1].localeCompare(b[1]));

  const choiceFields = filterableChoiceFields(driveDetail?.applicationForm?.fields);
  const choiceFilters = activeChoiceFilters(choiceFields, answerFilters);
  const driveName =
    driveDetail?.name ||
    driveOptions.find(([id]) => id === driveFilter)?.[1] ||
    "Selected drive";

  const filtered = applications.filter((a) => {
    const candidateName = a.applicantName || a.volunteerName || "";
    const volunteerCode = a.volunteerCode || "";
    const oppName = a.opportunityName || "";
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !q ||
      candidateName.toLowerCase().includes(q) ||
      volunteerCode.toLowerCase().includes(q) ||
      oppName.toLowerCase().includes(q);
    const matchesStatus =
      statusFilter === "all" ||
      a.status === statusFilter ||
      (statusFilter === "pending_review" && PENDING_STATUSES.includes(a.status));
    const matchesDrive = driveFilter === "all" || a.opportunityId === driveFilter;
    const matchesAnswers = applicationMatchesChoiceFilters(a.answers, choiceFilters);
    return matchesSearch && matchesStatus && matchesDrive && matchesAnswers;
  });

  const isClientNarrowed = !hasAnswerFilters && filtered.length !== applications.length;
  const visibleApplications = hasAnswerFilters
    ? filtered.slice(offset, offset + PAGE_SIZE)
    : filtered;
  const total = hasAnswerFilters || isClientNarrowed
    ? filtered.length
    : (applicationsData?.total ?? applications.length);
  const rangeStart = total === 0 ? 0 : (isClientNarrowed ? 1 : offset + 1);
  const rangeEnd = isClientNarrowed
    ? filtered.length
    : Math.min(offset + visibleApplications.length, total);

  return (
    <div className="space-y-6">
      {/* Page Header — search + status filter live inline with the title */}
      <div className="page-header">
        <div>
          <h1 className="page-title">Volunteer Applications</h1>
        </div>
        <div className="page-toolbar">
          <input
            type="text"
            className="search-input"
            placeholder="Search candidate name, ID or drive..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <div className="drive-filter-row">
            <Select
              aria-label="Filter by drive"
              value={driveFilter}
              onChange={changeDrive}
              options={[
                { value: "all", label: "All Drives" },
                ...driveOptions.map(([id, nm]) => ({ value: id, label: nm })),
              ]}
            />
            {driveSelected && (
              <button
                type="button"
                className={`btn answer-filter-btn ${choiceFilters.length > 0 ? "btn-primary" : "btn-secondary"}`}
                aria-label="Filter by answers"
                aria-pressed={choiceFilters.length > 0}
                title="Filter by answers"
                onClick={() => setAnswerFilterOpen(true)}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
                </svg>
                {choiceFilters.length > 0 && (
                  <span className="text-xs font-semibold" aria-hidden="true">{choiceFilters.length}</span>
                )}
              </button>
            )}
          </div>
          <Select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={changeStatus}
            options={[
              { value: "all", label: "All Application Statuses" },
              { value: "pending_review", label: "Pending Review" },
              { value: "selected", label: "Selected" },
              { value: "waitlisted", label: "Waitlisted" },
              { value: "rejected", label: "Rejected" },
            ]}
          />
        </div>
      </div>

      {/* Data Table */}
      <div className="table-card">
        <div className="table-responsive-wrapper">
          <table className="data-table">
            <thead>
              <tr>
                <th>Volunteer Candidate</th>
                <th>Target Opportunity</th>
                <th>Applied Timestamp</th>
                <th>Status</th>
                <th style={{ textAlign: "right" }}>Triage Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleApplications.map((a) => {
                const displayName = a.applicantName || a.volunteerName;
                const appliedDate = a.appliedAt
                  ? new Date(a.appliedAt).toLocaleDateString("en-PK", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                    })
                  : "—";

                return (
                  <tr key={a.id}>
                    <td>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            className="font-bold text-[var(--ink)] hover:underline text-left cursor-pointer"
                            onClick={() => setSelectedApp(a)}
                          >
                            {displayName}
                          </button>
                          {a.volunteerCode && (
                            <span className="font-mono text-[11px] font-semibold text-[var(--ink-2)] bg-[var(--surface-sunken)] px-1.5 py-0.5 rounded border border-[var(--line)]">
                              {a.volunteerCode}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[var(--ink-2)] mt-0.5">
                          {a.applicantEmail ?? "Verified Profile"}
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className="font-medium text-[var(--ink)]">{a.opportunityName}</span>
                    </td>
                    <td>
                      <span className="font-mono text-xs text-[var(--ink-2)]">{appliedDate}</span>
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          a.status === "selected"
                            ? "badge-pos"
                            : a.status === "waitlisted"
                            ? "badge-prog"
                            : a.status === "rejected"
                            ? "badge-neg"
                            : "badge-pend"
                        }`}
                      >
                        {STATUS_LABEL[a.status] ?? a.status}
                      </span>
                    </td>
                    <td style={{ textAlign: "right" }}>
                      {(() => {
                        const rowBusy = busy?.id === a.id;
                        const isPending = PENDING_STATUSES.includes(a.status);
                        const isReconsidering = reconsideringId === a.id;
                        const showDecisionButtons = isPending || isReconsidering;
                        return (
                          <div className="inline-flex items-center gap-1.5 justify-end">
                            <button
                              type="button"
                              onClick={() => setSelectedApp(a)}
                              className="btn btn-secondary btn-xs"
                              title="View submitted questionnaire answers"
                              disabled={rowBusy}
                            >
                              Review Answers
                            </button>

                            {perms.canTriageApplications ? (
                              showDecisionButtons ? (
                                <>
                                  <DecisionButton
                                    decision="selected"
                                    loading={rowBusy && busy?.decision === "selected"}
                                    disabled={rowBusy}
                                    onClick={() => decideFromRow(a.id, "selected")}
                                  />
                                  <DecisionButton
                                    decision="waitlisted"
                                    loading={rowBusy && busy?.decision === "waitlisted"}
                                    disabled={rowBusy}
                                    onClick={() => decideFromRow(a.id, "waitlisted")}
                                  />
                                  <DecisionButton
                                    decision="rejected"
                                    loading={rowBusy && busy?.decision === "rejected"}
                                    disabled={rowBusy}
                                    onClick={() => decideFromRow(a.id, "rejected")}
                                  />
                                  {isReconsidering && !isPending && (
                                    <button
                                      type="button"
                                      className="btn btn-secondary btn-xs"
                                      onClick={() => setReconsideringId(null)}
                                      disabled={rowBusy}
                                    >
                                      Cancel
                                    </button>
                                  )}
                                </>
                              ) : (
                                <button
                                  type="button"
                                  className="btn btn-primary btn-xs"
                                  onClick={() => setReconsideringId(a.id)}
                                >
                                  Reconsider
                                </button>
                              )
                            ) : (
                              <span className="badge badge-neu text-xs">Read-only</span>
                            )}
                          </div>
                        );
                      })()}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {filtered.length === 0 && !loading && (
        <div className="panel p-8 text-center">
          <p className="text-sm text-[var(--ink-2)]">No applications matching the selected criteria.</p>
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

      {/* Candidate Review Drawer */}
      <ApplicationReviewDrawer
        application={selectedApp}
        isOpen={Boolean(selectedApp)}
        onClose={() => setSelectedApp(null)}
        onDecide={handleDecide}
        canTriage={perms.canTriageApplications}
        organizationId={organizationId}
        staffToken={staffToken}
      />
      <ApplicationAnswerFilterDrawer
        isOpen={answerFilterOpen && driveSelected}
        onClose={() => setAnswerFilterOpen(false)}
        driveName={driveName}
        fields={driveFormLoading ? [] : choiceFields}
        loading={Boolean(driveFormLoading)}
        error={!driveDetail && driveFormError ? "Could not load this drive's form." : null}
        selection={answerFilters}
        onChange={setFieldFilter}
        onClear={() => {
          setAnswerFilters({});
          setOffset(0);
        }}
      />
    </div>
  );
}

export default function YouthRepublicApplicationsPage() {
  const perms = useStaffPermissions();
  return (
    <AccessDeniedGate
      allowed={perms.canViewApplications}
      sectionName="Applications"
    >
      <Suspense fallback={<ListPageSkeleton columns={5} rows={8} filterBar={false} toolbarItems={3} />}>
        <ApplicationsContent />
      </Suspense>
    </AccessDeniedGate>
  );
}
