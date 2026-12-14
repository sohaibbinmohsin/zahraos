"use client";

import { useCallback, useEffect, useState } from "react";
import {
  listActivityHours,
  listOpportunities,
  listParticipationForOpportunity,
  type ActivityListRow,
  type VerifyHoursPayload,
} from "@/lib/youthRepublicFunctions";
import useSWR from "swr";
import { useSelectedOrg, useShellAccessToken, useShellStaffToken } from "@/components/shell/AppShell";
import { commitHoursApproval, decideHoursApproval } from "@/lib/platformFunctions";
import { BulkAssignHoursForm, type ParticipantOption } from "@/components/youth-republic/BulkAssignHoursForm";
import { AdjustHoursDrawer } from "@/components/youth-republic/AdjustHoursDrawer";
import { useToast } from "@/components/shell/ToastContext";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { LoadingButton } from "@/components/ui/LoadingButton";
import { ListPageSkeleton } from "@/components/ui/skeletons";
import { useStaffPermissions } from "@/components/shell/useStaffPermissions";
import { AccessDeniedGate } from "@/components/shell/AccessDeniedGate";

// Two verification-status values mean "awaiting review" — a shift the
// volunteer logged (`recorded`) and one carried over from older data
// (`pending`). The "Pending Review" filter matches either.
const PENDING_HOURS_STATUSES = ["recorded", "pending"];

const HOURS_STATUS_LABEL: Record<string, string> = {
  recorded: "pending review",
  pending: "pending review",
  verified: "verified",
  rejected: "rejected",
};

const PAGE_SIZE = 25;

export default function YouthRepublicHoursPage() {
  const organizationId = useSelectedOrg();
  const { showToast } = useToast();
  const staffToken = useShellStaffToken();
  const accessToken = useShellAccessToken();
  const perms = useStaffPermissions();
  const [selectedOpportunityId, setSelectedOpportunityId] = useState("");
  const [participants, setParticipants] = useState<ParticipantOption[]>([]);

  // Drawer & Filter states
  const [adjustingRow, setAdjustingRow] = useState<ActivityListRow | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedStatus, setSelectedStatus] = useState("pending");
  const [selectedDrive, setSelectedDrive] = useState("all");
  const [offset, setOffset] = useState(0);
  const [showBulkAssign, setShowBulkAssign] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [approval, setApproval] = useState<Record<string, boolean>>({});
  const [volunteerIdRequired, setVolunteerIdRequired] = useState(false);

  const closeBulkAssign = useCallback(() => {
    setShowBulkAssign(false);
    setSelectedOpportunityId("");
  }, []);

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
    data: hoursData,
    isLoading: loading,
    mutate: load,
  } = useSWR(
    organizationId && staffToken && perms.canViewHours
      ? ["hoursPage", organizationId, selectedDrive, selectedStatus, debouncedSearch, offset]
      : null,
    async () =>
      await listActivityHours(
        {
          organizationId: organizationId!,
          opportunityId: selectedDrive !== "all" ? selectedDrive : undefined,
          verificationStatus: selectedStatus !== "all" ? selectedStatus : undefined,
          search: debouncedSearch || undefined,
          limit: PAGE_SIZE,
          offset,
        },
        staffToken!,
      ),
    { onError: (err) => console.error("Failed to load activity hours", err) },
  );

  const { data: opportunitiesData } = useSWR(
    organizationId && staffToken && perms.canViewHours && perms.canViewDrives
      ? ["hoursOpportunities", organizationId]
      : null,
    async () => await listOpportunities({ organizationId: organizationId! }, staffToken!),
    { shouldRetryOnError: false, revalidateOnFocus: false },
  );

  const activity = hoursData?.activity ?? [];
  const opportunities = opportunitiesData?.opportunities ?? [];
  const activityIds = activity.map((row) => row.id).join(",");

  useEffect(() => {
    if (!organizationId || !accessToken || !activityIds) {
      setApproval({});
      setVolunteerIdRequired(false);
      return;
    }
    let cancelled = false;
    const ids = activityIds.split(",");
    decideHoursApproval({ organizationId, activityHoursIds: ids }, accessToken)
      .then((result) => {
        if (cancelled) return;
        const next: Record<string, boolean> = {};
        for (const row of result.decisions) next[row.id] = row.canApprove;
        setApproval(next);
        setVolunteerIdRequired(Boolean(result.volunteerIdRequired));
      })
      .catch(() => {
        if (!cancelled) {
          setApproval({});
          setVolunteerIdRequired(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [organizationId, accessToken, activityIds]);

  useEffect(() => {
    async function loadParticipants() {
      if (!organizationId || !staffToken || !selectedOpportunityId) {
        setParticipants([]);
        return;
      }
      try {
        const result = await listParticipationForOpportunity(
          { organizationId, opportunityId: selectedOpportunityId },
          staffToken,
        );
        setParticipants(
          result.participants.map((p) => ({
            participationId: p.participationId,
            volunteerCode: p.volunteerCode ?? null,
            volunteerName: p.volunteerName,
          })),
        );
      } catch (err) {
        console.error(err);
      }
    }
    loadParticipants();
  }, [organizationId, staffToken, selectedOpportunityId]);

  function rowApprovable(activityHoursId: string) {
    return perms.canApproveHours && approval[activityHoursId] === true;
  }

  async function handleVerify(activityHoursId: string, hoursSubmitted: number) {
    if (!accessToken || !organizationId) return;
    setVerifyingId(activityHoursId);
    try {
      await commitHoursApproval({
        organizationId,
        activityHoursId,
        decision: "verified",
        hoursVerified: hoursSubmitted,
      }, accessToken);
      showToast("Shift hours accredited.");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? `Could not accredit hours: ${err.message}` : "Could not accredit hours.", "error");
    } finally {
      setVerifyingId(null);
    }
  }

  async function handleSaveAdjustment(payload: Omit<VerifyHoursPayload, "approvalGrant">) {
    if (!accessToken || !organizationId) return;
    await commitHoursApproval({ organizationId, ...payload }, accessToken);
    showToast("Shift hours adjustment recorded.");
    await load();
  }

  if (!organizationId) {
    return (
      <AccessDeniedGate
        allowed={perms.canViewHours}
        sectionName="Hours"
      >
        <div className="panel p-8 text-center">
          <p className="text-[var(--ink-2)] font-medium">Select an organization to see its activity hours.</p>
        </div>
      </AccessDeniedGate>
    );
  }

  if (loading && activity.length === 0) {
    return (
      <AccessDeniedGate
        allowed={perms.canViewHours}
        sectionName="Hours"
      >
        <ListPageSkeleton columns={7} rows={6} filterBar={false} toolbarItems={4} />
      </AccessDeniedGate>
    );
  }

  const driveOptions =
    opportunities.length > 0
      ? opportunities
          .map((o) => ({ value: o.id, label: o.name }))
          .sort((a, b) => a.label.localeCompare(b.label))
      : [...new Set(activity.map((a) => a.opportunityName).filter(Boolean))]
          .sort()
          .map((nm) => ({ value: nm, label: nm }));

  const selectedDriveName =
    opportunities.find((o) => o.id === selectedDrive)?.name ?? selectedDrive;

  const filtered = activity.filter((a) => {
    const q = searchQuery.toLowerCase().trim();
    const volunteerCode = a.volunteerCode || "";
    const matchesSearch =
      !q ||
      a.volunteerName.toLowerCase().includes(q) ||
      volunteerCode.toLowerCase().includes(q) ||
      a.opportunityName.toLowerCase().includes(q);
    const matchesStatus =
      selectedStatus === "all" ||
      a.verificationStatus === selectedStatus ||
      (selectedStatus === "pending" && PENDING_HOURS_STATUSES.includes(a.verificationStatus));
    const matchesDrive = selectedDrive === "all" || a.opportunityName === selectedDriveName;
    return matchesSearch && matchesStatus && matchesDrive;
  });

  const isClientNarrowed = filtered.length !== activity.length;
  const total = isClientNarrowed ? filtered.length : (hoursData?.total ?? activity.length);
  const rangeStart = total === 0 ? 0 : (isClientNarrowed ? 1 : offset + 1);
  const rangeEnd = isClientNarrowed ? filtered.length : Math.min(offset + filtered.length, total);

  return (
    <AccessDeniedGate
      allowed={perms.canViewHours}
      sectionName="Hours"
    >
      <div className="space-y-6">
      {volunteerIdRequired && (
        <div className="panel p-4 text-sm text-[var(--ink)]" role="status">
          Contact an admin to add your Youth Republic id before you can verify hours.
        </div>
      )}
      {/* Page Header */}
      <div className="page-header">
        <div>
          <h1 className="page-title">Hours Verification &amp; Accreditation</h1>
        </div>
        <div className="page-toolbar">
          <input
            type="text"
            className="search-input"
            placeholder="Search volunteer name, ID or drive..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <Select
            aria-label="Filter by drive"
            value={selectedDrive}
            onChange={(next) => {
              setSelectedDrive(next);
              setOffset(0);
            }}
            options={[
              { value: "all", label: "All Drives" },
              ...driveOptions,
            ]}
          />
          <Select
            aria-label="Filter by status"
            value={selectedStatus}
            onChange={(next) => {
              setSelectedStatus(next);
              setOffset(0);
            }}
            options={[
              { value: "all", label: "All Verification Statuses" },
              { value: "pending", label: "Pending Review" },
              { value: "verified", label: "Verified & Accredited" },
              { value: "rejected", label: "Rejected" },
            ]}
          />
          {perms.canApproveHours && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setShowBulkAssign(true)}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              <span>Bulk-Assign Hours</span>
            </button>
          )}
        </div>
      </div>

      {/* Data Table */}
      <div className="table-card">
        <div className="table-responsive-wrapper">
          <table className="data-table">
            <thead>
              <tr>
                <th>Volunteer Name</th>
                <th>Opportunity / Drive</th>
                <th>Shift Date</th>
                <th>Claimed Hours</th>
                <th>Accredited Hours</th>
                <th>Status</th>
                <th style={{ textAlign: "right" }}>Verification Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((a) => {
                const isPending = a.verificationStatus === "recorded" || a.verificationStatus === "pending";
                const isVerified = a.verificationStatus === "verified";
                const isRejected = a.verificationStatus === "rejected";
                const hoursClaimed = a.hoursSubmitted;
                const hoursAccredited = a.hoursVerified ?? (isVerified ? hoursClaimed : "—");

                return (
                  <tr key={a.id}>
                    <td>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-[var(--ink)]">{a.volunteerName}</span>
                          {a.volunteerCode && (
                            <span className="font-mono text-[11px] font-semibold text-[var(--ink-2)] bg-[var(--surface-sunken)] px-1.5 py-0.5 rounded border border-[var(--line)]">
                              {a.volunteerCode}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[var(--ink-2)] mt-0.5">{a.role ?? "General Volunteer"}</div>
                      </div>
                    </td>
                    <td>
                      <span className="font-medium text-[var(--ink)]">{a.opportunityName}</span>
                    </td>
                    <td>
                      <span className="font-mono text-xs text-[var(--ink-2)]">{a.activityDate}</span>
                    </td>
                    <td>
                      <span className="font-mono font-semibold text-[var(--ink)]">{hoursClaimed} hrs</span>
                    </td>
                    <td>
                      <span className="font-mono font-bold text-emerald-700">
                        {typeof hoursAccredited === "number" ? `${hoursAccredited} hrs` : hoursAccredited}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          isVerified
                            ? "badge-pos"
                            : isRejected
                            ? "badge-neg"
                            : "badge-pend"
                        }`}
                      >
                        {HOURS_STATUS_LABEL[a.verificationStatus] ?? a.verificationStatus}
                      </span>
                    </td>
                    <td style={{ textAlign: "right" }}>
                      {rowApprovable(a.id) ? (
                        <div className="inline-flex items-center gap-1.5 justify-end">
                          {isPending && (
                            <LoadingButton
                              onClick={() => handleVerify(a.id, a.hoursSubmitted)}
                              className="btn btn-primary btn-xs"
                              loading={verifyingId === a.id}
                              loadingText="Accrediting…"
                              disabled={verifyingId !== null}
                            >
                              Verify
                            </LoadingButton>
                          )}

                          <button
                            type="button"
                            onClick={() => setAdjustingRow(a)}
                            className="btn btn-secondary btn-xs"
                            disabled={verifyingId === a.id}
                          >
                            Adjust Hours
                          </button>
                        </div>
                      ) : (
                        <span className="badge badge-neu text-xs">Read-only</span>
                      )}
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
          <p className="text-sm text-[var(--ink-2)]">No shift logs found matching the filter criteria.</p>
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

      {/* Adjust Hours Slide-Out Drawer */}
      <AdjustHoursDrawer
        activityRow={adjustingRow}
        isOpen={Boolean(adjustingRow)}
        onClose={() => setAdjustingRow(null)}
        onSave={handleSaveAdjustment}
        canApprove={Boolean(adjustingRow && rowApprovable(adjustingRow.id))}
        organizationId={organizationId}
        staffToken={staffToken}
      />

      {/* Bulk-Assign Hours Modal */}
      <Modal
        isOpen={showBulkAssign}
        onClose={closeBulkAssign}
        title="Bulk-Assign Shift Hours"
        description="Accredit hours across confirmed participants for a drive."
        maxWidth={520}
      >
        <div className="space-y-4">
          <div className="form-group">
            <label className="form-label">Opportunity / drive</label>
            <Select
              aria-label="Opportunity / drive"
              value={selectedOpportunityId}
              onChange={setSelectedOpportunityId}
              options={[
                { value: "", label: "Select a drive" },
                ...opportunities.map((o) => ({ value: o.id, label: o.name })),
              ]}
            />
          </div>

          {selectedOpportunityId && staffToken ? (
            <BulkAssignHoursForm
              organizationId={organizationId}
              opportunityId={selectedOpportunityId}
              participants={participants}
              staffToken={staffToken}
              onCancel={closeBulkAssign}
              onAssigned={() => {
                showToast("Bulk hours assigned successfully.");
                closeBulkAssign();
                load();
              }}
            />
          ) : (
            <p className="text-xs text-[var(--ink-2)]">
              Pick a drive to choose participants and assign hours.
            </p>
          )}
        </div>
      </Modal>
    </div>
    </AccessDeniedGate>
  );
}
