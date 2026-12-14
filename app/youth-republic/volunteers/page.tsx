"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  listVolunteers,
  getVolunteerDetail,
  type VolunteerDetail,
} from "@/lib/youthRepublicFunctions";
import useSWR from "swr";
import { useSelectedOrg, useShellStaffToken } from "@/components/shell/AppShell";
import { VolunteerProfileDrawer } from "@/components/youth-republic/VolunteerProfileDrawer";
import { ListPageSkeleton } from "@/components/ui/skeletons";
import { useStaffPermissions } from "@/components/shell/useStaffPermissions";
import { AccessDeniedGate } from "@/components/shell/AccessDeniedGate";

const PAGE_SIZE = 25;

export default function YouthRepublicVolunteersPage() {
  const organizationId = useSelectedOrg();
  const staffToken = useShellStaffToken();
  const perms = useStaffPermissions();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [offset, setOffset] = useState(0);

  // Drawer state
  const [selectedVolunteer, setSelectedVolunteer] = useState<VolunteerDetail | null>(null);

  // The search term and offset are part of the cache key, so moving back and
  // forth between pages or re-running a search shows cached results instantly.
  const {
    data,
    isLoading: loading,
  } = useSWR(
    organizationId && staffToken && perms.canViewVolunteers
      ? ["listVolunteers", organizationId, debouncedSearch, offset]
      : null,
    async () =>
      await listVolunteers(
        {
          organizationId: organizationId!,
          search: debouncedSearch || undefined,
          limit: PAGE_SIZE,
          offset,
        },
        staffToken!,
      ),
    { onError: (err) => console.error("Failed to load volunteers", err) },
  );

  const volunteers = data?.volunteers ?? [];
  const total = data?.total ?? volunteers.length;
  const rangeStart = total === 0 ? 0 : offset + 1;
  const rangeEnd = Math.min(offset + volunteers.length, total);

  // Reset to page 1 when switching organizations
  useEffect(() => {
    setOffset(0);
  }, [organizationId]);

  // Live search — debounced so we don't fire a request per keystroke.
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setOffset(0);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  async function handleOpenProfile(volunteerId: string) {
    if (!organizationId || !staffToken) return;
    try {
      const detail = await getVolunteerDetail({ organizationId, volunteerId }, staffToken);
      setSelectedVolunteer(detail);
    } catch (err) {
      console.error(err);
    }
  }

  if (!organizationId) {
    return (
      <AccessDeniedGate
        allowed={perms.canViewVolunteers}
        sectionName="Volunteers"
      >
        <div className="panel p-8 text-center">
          <p className="text-[var(--ink-2)] font-medium">Select an organization to see its volunteers directory.</p>
        </div>
      </AccessDeniedGate>
    );
  }

  if (loading && volunteers.length === 0) {
    return (
      <AccessDeniedGate
        allowed={perms.canViewVolunteers}
        sectionName="Volunteers"
      >
        <ListPageSkeleton columns={5} rows={6} filterBar={false} toolbarItems={1} />
      </AccessDeniedGate>
    );
  }

  return (
    <AccessDeniedGate
      allowed={perms.canViewVolunteers}
      sectionName="Volunteers"
    >
      <div className="space-y-6">
        {/* Page Header — search lives inline with the title */}
        <div className="page-header">
          <div>
            <h1 className="page-title">Volunteers Directory</h1>
          </div>
          <div className="page-toolbar">
            <label htmlFor="volunteerSearch" className="sr-only">Search</label>
            <input
              id="volunteerSearch"
              type="search"
              className="search-input"
              placeholder="Search by student name, CNIC, or institution..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {/* Data Table */}
        <div className="table-card">
          <div className="table-responsive-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Volunteer Name &amp; Code</th>
                  <th>Academic Institution</th>
                  <th>Location / Chapter</th>
                  <th>Clearance Status</th>
                  <th style={{ textAlign: "right" }}>Portfolio Actions</th>
                </tr>
              </thead>
              <tbody>
                {volunteers.map((v) => (
                  <tr key={v.id}>
                    <td>
                      <div>
                        <Link
                          href={`/youth-republic/volunteers/${v.id}`}
                          className="font-bold text-[var(--ink)] hover:underline"
                        >
                          {v.fullName}
                        </Link>
                        <div className="font-mono text-xs text-[var(--ink-2)] mt-0.5">
                          {v.volunteerCode || `YR-2026-${v.id.slice(0, 5)}`} · {v.email}
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="font-medium text-[var(--ink)]">{v.institution}</div>
                      {v.institutionBranch && (
                        <div className="text-xs text-[var(--ink-2)] mt-0.5">{v.institutionBranch}</div>
                      )}
                    </td>
                    <td>
                      <span className="text-[var(--ink-2)]">{v.city}, {v.province}</span>
                    </td>
                    <td>
                      <span className={`badge ${v.status === "active" ? "badge-pos" : v.status === "rejected" ? "badge-neg" : "badge-neu"}`}>
                        {v.status === "rejected" ? "Rejected" : v.status}
                      </span>
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <button
                        type="button"
                        onClick={() => handleOpenProfile(v.id)}
                        className="btn btn-secondary btn-xs"
                      >
                        View Portfolio
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {volunteers.length === 0 && !loading && (
          <div className="panel p-8 text-center">
            <p className="text-sm text-[var(--ink-2)]">No volunteers found matching your query.</p>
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

        {/* Slide-Out Portfolio Drawer */}
        <VolunteerProfileDrawer
          detail={selectedVolunteer}
          isOpen={Boolean(selectedVolunteer)}
          onClose={() => setSelectedVolunteer(null)}
        />
      </div>
    </AccessDeniedGate>
  );
}
