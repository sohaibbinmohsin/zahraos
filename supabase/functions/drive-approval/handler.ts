import { SupabaseClient } from "@supabase/supabase-js";
import {
  canApproveDrive,
  drivePersonFromRecords,
  type DriveApprovalPerson,
  type DriveLocation,
} from "../../../lib/driveApproval.ts";
import {
  type AssignmentRow,
  type ChapterCityRow,
  type OrgRoleRow,
  type RoleNameRow,
  type StaffApprovalRow,
} from "../../../lib/hoursApproval.ts";
import {
  signDriveApprovalGrant,
  type DriveApprovalDecision,
} from "../_shared/driveApprovalGrant.ts";
import { functionsUrlForModule } from "../_shared/moduleBackends.ts";
import { mintStaffToken } from "../mint-staff-token/handler.ts";

export interface DriveApprovalInput {
  organizationId?: string;
  opportunityId?: string;
  decision?: DriveApprovalDecision;
  rejectionReason?: string;
}

export interface DriveApprovalResult {
  opportunityId: string;
  decision: DriveApprovalDecision;
  statusOverride: "open" | "rejected";
}

export interface DriveReviewer {
  staffId: string;
  platformOwner: boolean;
}

export interface DriveApprovalDeps {
  fetchImpl?: typeof fetch;
  mintStaffTokenImpl?: typeof mintStaffToken;
  signDriveApprovalGrantImpl?: typeof signDriveApprovalGrant;
  functionsUrlForModuleImpl?: typeof functionsUrlForModule;
}

interface RemoteOpportunityDetail {
  id: string;
  orgId: string | null;
  chapterId: string | null;
  city: string | null;
  computedStatus: string | null;
  statusOverride: string | null;
  submittedByStaffId: string | null;
  createdBy: string | null;
}

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function moduleKeyOf(value: unknown): string | null {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row !== "object" || !("key" in row)) return null;
  return asText((row as { key: unknown }).key);
}

function staffRow(row: {
  id: string;
  email: string | null;
  platform_owner: boolean;
  status: string;
  youth_republic_volunteer_id?: string | null;
}): StaffApprovalRow {
  return {
    id: row.id,
    email: row.email,
    platformOwner: Boolean(row.platform_owner),
    status: row.status,
    volunteerId: row.youth_republic_volunteer_id ?? null,
  };
}

export async function reviewDriveApproval(
  supabase: SupabaseClient,
  reviewer: DriveReviewer,
  input: DriveApprovalInput,
  deps: DriveApprovalDeps = {},
): Promise<DriveApprovalResult> {
  const organizationId = input.organizationId?.trim();
  const opportunityId = input.opportunityId?.trim();
  const decision = input.decision;
  if (!organizationId || !opportunityId) throw new Error("invalid_input");
  if (decision !== "approved" && decision !== "rejected") {
    throw new Error("invalid_input");
  }
  const rejectionReason = typeof input.rejectionReason === "string"
    ? input.rejectionReason.trim()
    : "";

  const fetchFn = deps.fetchImpl ?? fetch;
  const mintToken = deps.mintStaffTokenImpl ?? mintStaffToken;
  const signGrant = deps.signDriveApprovalGrantImpl ?? signDriveApprovalGrant;
  const resolveUrl = deps.functionsUrlForModuleImpl ?? functionsUrlForModule;

  const baseUrl = resolveUrl("youth-republic");
  if (!baseUrl) throw new Error("youth_republic_unconfigured");
  const normalizedBaseUrl = baseUrl.replace(/\/$/, "");

  const lookupToken = await mintToken(supabase, reviewer.staffId, true, { ttlSeconds: 60 });
  const opportunity = await loadOpportunity(
    fetchFn,
    normalizedBaseUrl,
    lookupToken,
    opportunityId,
  );
  const staffToken = await staffTokenFor(supabase, reviewer, mintToken);

  if (opportunity.orgId && opportunity.orgId !== organizationId) {
    throw new Error("forbidden");
  }

  const currentStatus = opportunity.computedStatus ?? opportunity.statusOverride;
  if (currentStatus !== "pending_approval") {
    throw new Error("not_pending_approval");
  }

  const submitterStaffId = opportunity.submittedByStaffId ?? opportunity.createdBy;
  const directory = await loadDirectory(
    supabase,
    organizationId,
    reviewer.staffId,
    submitterStaffId,
  );

  const caller = directory.people.get(reviewer.staffId);
  if (!caller) throw new Error("forbidden");

  const submitter = submitterStaffId
    ? directory.people.get(submitterStaffId) ?? null
    : null;

  const chapter = opportunity.chapterId
    ? directory.chapters.find((row) => row.id === opportunity.chapterId) ?? null
    : null;
  const drive: DriveLocation = {
    chapterId: opportunity.chapterId,
    city: opportunity.city ?? chapter?.city ?? null,
  };

  if (!canApproveDrive(caller, submitter, drive)) {
    throw new Error("forbidden");
  }

  const statusOverride = decision === "approved" ? "open" : "rejected";
  const grant = await signGrant({
    opportunityId,
    organizationId,
    decision,
    reviewerStaffId: reviewer.staffId,
    rejectionReason: decision === "rejected" ? (rejectionReason || null) : null,
  });

  const updateBody: Record<string, unknown> = {
    opportunityId,
    organizationId,
    statusOverride,
  };
  if (decision === "rejected" && rejectionReason) {
    updateBody.rejectionReason = rejectionReason;
  }

  const updateResponse = await fetchFn(`${normalizedBaseUrl}/update-opportunity`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${staffToken}`,
      "x-drive-approval-grant": grant,
    },
    body: JSON.stringify(updateBody),
  });
  const updatePayload = await updateResponse.json().catch(() => ({}));
  if (!updateResponse.ok) {
    throw new Error(
      typeof updatePayload.error === "string"
        ? updatePayload.error
        : "youth_republic_unavailable",
    );
  }

  return {
    opportunityId,
    decision,
    statusOverride,
  };
}

async function staffTokenFor(
  supabase: SupabaseClient,
  reviewer: DriveReviewer,
  mintToken: typeof mintStaffToken,
): Promise<string> {
  const { data: staff, error } = await supabase
    .from("staff")
    .select("platform_owner")
    .eq("id", reviewer.staffId)
    .single();
  if (error || !staff) throw new Error("forbidden");
  return await mintToken(supabase, reviewer.staffId, Boolean(staff.platform_owner));
}

async function loadOpportunity(
  fetchFn: typeof fetch,
  baseUrl: string,
  staffToken: string,
  opportunityId: string,
): Promise<RemoteOpportunityDetail> {
  const response = await fetchFn(`${baseUrl}/get-opportunity-detail`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${staffToken}`,
    },
    body: JSON.stringify({ opportunityId }),
  });
  const payload = await response.json().catch(() => ({}));
  if (response.status === 404 || payload?.error === "not_found") {
    throw new Error("not_found");
  }
  if (!response.ok) {
    throw new Error(
      typeof payload?.error === "string"
        ? payload.error
        : "youth_republic_unavailable",
    );
  }
  return {
    id: asText(payload.id) ?? opportunityId,
    orgId: asText(payload.orgId),
    chapterId: asText(payload.chapterId),
    city: asText(payload.city),
    computedStatus: asText(payload.computedStatus),
    statusOverride: asText(payload.statusOverride),
    submittedByStaffId: asText(payload.submittedByStaffId),
    createdBy: asText(payload.createdBy),
  };
}

async function loadDirectory(
  supabase: SupabaseClient,
  organizationId: string,
  callerStaffId: string,
  submitterStaffId: string | null,
): Promise<{
  people: Map<string, DriveApprovalPerson>;
  chapters: ChapterCityRow[];
}> {
  const requestedStaffIds = submitterStaffId && submitterStaffId !== callerStaffId
    ? [callerStaffId, submitterStaffId]
    : [callerStaffId];

  const { data: staffData, error: staffError } = await supabase
    .from("staff")
    .select("id, email, platform_owner, status, youth_republic_volunteer_id")
    .in("id", requestedStaffIds);
  if (staffError) throw staffError;

  const staffRows = (staffData ?? []).map(staffRow);
  const callerRow = staffRows.find((row) => row.id === callerStaffId);
  if (!callerRow) throw new Error("forbidden");

  const staffIds = staffRows.map((row) => row.id);

  const { data: orgRoleData, error: orgError } = await supabase
    .from("staff_org_roles")
    .select("staff_id, org_tier")
    .eq("organization_id", organizationId)
    .in("staff_id", staffIds);
  if (orgError) throw orgError;

  const { data: assignmentData, error: assignmentError } = await supabase
    .from("staff_role_assignments")
    .select("staff_id, role_id, scope_kind, chapter_id")
    .eq("organization_id", organizationId)
    .in("staff_id", staffIds);
  if (assignmentError) throw assignmentError;

  const assignments = (assignmentData ?? []) as Array<{
    staff_id: string;
    role_id: string;
    scope_kind: string;
    chapter_id: string | null;
  }>;
  const roleIds = [...new Set(assignments.map((row) => row.role_id))];
  let roles: RoleNameRow[] = [];
  if (roleIds.length > 0) {
    const { data, error } = await supabase
      .from("roles")
      .select("id, name, modules(key)")
      .in("id", roleIds);
    if (error) throw error;
    roles = (data ?? []).map((row) => ({
      id: row.id as string,
      name: row.name as string,
      moduleKey: moduleKeyOf(row.modules),
    }));
  }

  const { data: chapterData, error: chapterError } = await supabase
    .from("chapters")
    .select("id, city")
    .eq("organization_id", organizationId);
  if (chapterError) throw chapterError;
  const chapters: ChapterCityRow[] = (chapterData ?? []).map((row) => ({
    id: row.id as string,
    city: (row.city as string | null) ?? null,
  }));

  const orgRoles: OrgRoleRow[] = (orgRoleData ?? []).map((row) => ({
    staffId: row.staff_id as string,
    orgTier: (row.org_tier as string | null) ?? null,
  }));
  const assignmentRows: AssignmentRow[] = assignments.map((row) => ({
    staffId: row.staff_id,
    roleId: row.role_id,
    scopeKind: row.scope_kind,
    chapterId: row.chapter_id,
  }));

  const people = new Map<string, DriveApprovalPerson>();
  for (const staff of staffRows) {
    people.set(
      staff.id,
      drivePersonFromRecords(staff, orgRoles, assignmentRows, roles, chapters),
    );
  }

  return { people, chapters };
}
