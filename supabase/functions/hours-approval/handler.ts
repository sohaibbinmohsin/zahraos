import { SupabaseClient } from "@supabase/supabase-js";
import {
  approvalPersonFromRecords,
  canApproveLoggedHours,
  mayVerifyHoursWithoutYouthRepublicId,
  normalizeEmail,
  YOUTH_REPUBLIC_ID_REQUIRED_MESSAGE,
  volunteerLogger,
  type ApprovalPerson,
  type AssignmentRow,
  type ChapterCityRow,
  type OrgRoleRow,
  type RoleNameRow,
  type StaffApprovalRow,
} from "../../../lib/hoursApproval.ts";
import { functionsUrlForModule } from "../_shared/moduleBackends.ts";
import { signHoursApprovalGrant } from "../_shared/hoursApprovalGrant.ts";
import { mintStaffToken } from "../mint-staff-token/handler.ts";
import { verifyStaffJwt } from "../_shared/staffJwt.ts";
import { isImpersonationTokenExpired } from "../../../lib/impersonationPolicy.ts";

export interface HoursApprovalInput {
  organizationId?: string;
  activityHoursIds?: string[];
  activityHoursId?: string;
  mode?: "decide" | "commit";
  decision?: "verified" | "rejected";
  hoursVerified?: number;
  rejectionReason?: string;
}

export interface HoursApprovalDecision {
  id: string;
  canApprove: boolean;
}

interface RemoteHour {
  id: string;
  volunteerId: string | null;
  volunteerEmail: string | null;
  chapterId: string | null;
}

interface Reviewer {
  staffId: string;
  platformOwner: boolean;
}

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function moduleKeyOf(value: unknown): string | null {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row !== "object" || !("key" in row)) return null;
  return asText((row as { key: unknown }).key);
}

export async function reviewerForDecision(req: Request, session: Reviewer): Promise<Reviewer> {
  const header = req.headers.get("x-zahra-impersonation") ?? req.headers.get("X-Zahra-Impersonation");
  if (!header?.trim()) return session;
  try {
    const payload = await verifyStaffJwt(header.trim());
    if (isImpersonationTokenExpired(payload)) return session;
    const staffId = asText(payload.staff_id);
    if (!staffId) return session;
    return { staffId, platformOwner: payload.platform_owner === true };
  } catch {
    return session;
  }
}

export async function reviewHoursApproval(
  supabase: SupabaseClient,
  reviewer: Reviewer,
  input: HoursApprovalInput,
): Promise<{ decisions: HoursApprovalDecision[]; activityHoursId?: string; volunteerIdRequired?: boolean }> {
  const organizationId = input.organizationId?.trim();
  if (!organizationId) throw new Error("invalid_input");

  const mode = input.mode === "commit" ? "commit" : "decide";
  const requested = mode === "commit" ? [input.activityHoursId] : input.activityHoursIds ?? [];
  const ids = requested
    .filter((id): id is string => typeof id === "string" && id.trim().length > 0)
    .slice(0, 100);
  if (mode === "commit" && ids.length !== 1) throw new Error("invalid_input");
  if (mode === "commit" && input.decision !== "verified" && input.decision !== "rejected") {
    throw new Error("invalid_input");
  }
  if (ids.length === 0) return { decisions: [] };

  const staffToken = await staffTokenFor(supabase, reviewer);
  const hours = await loadHours(staffToken, organizationId, ids);
  const directory = await loadDirectory(
    supabase,
    organizationId,
    reviewer.staffId,
    hours.map((hour) => hour.volunteerEmail).filter((email): email is string => Boolean(email)),
    hours.map((hour) => hour.volunteerId).filter((id): id is string => Boolean(id)),
  );
  const caller = directory.people.get(reviewer.staffId);
  if (!caller) throw new Error("forbidden");
  const volunteerIdRequired = !mayVerifyHoursWithoutYouthRepublicId(caller) && !caller.volunteerId;
  if (mode === "commit" && volunteerIdRequired) throw new Error(YOUTH_REPUBLIC_ID_REQUIRED_MESSAGE);

  const decisions = ids.map((id) => {
    const hour = hours.find((row) => row.id === id);
    if (!hour || volunteerIdRequired) return { id, canApprove: false };
    const logger = loggerFor(directory, hour.volunteerEmail, hour.volunteerId);
    const chapter = hour.chapterId
      ? directory.chapters.find((row) => row.id === hour.chapterId) ?? null
      : null;
    return {
      id,
      canApprove: canApproveLoggedHours(caller, logger, {
        chapterId: hour.chapterId,
        city: chapter?.city ?? null,
        volunteerId: hour.volunteerId,
      }),
    };
  });

  if (mode === "decide") return { decisions, volunteerIdRequired };
  const decision = decisions[0];
  if (!decision?.canApprove) throw new Error("forbidden");
  const approvalGrant = await signHoursApprovalGrant(decision.id, reviewer.staffId);
  await postYouthRepublic("verify-hours", staffToken, {
    activityHoursId: decision.id,
    decision: input.decision,
    hoursVerified: input.hoursVerified,
    rejectionReason: input.rejectionReason,
    approvalGrant,
  });
  return { decisions, activityHoursId: decision.id };
}

function loggerFor(
  directory: {
    staffByEmail: Map<string, string>;
    staffByVolunteerId: Map<string, string>;
    people: Map<string, ApprovalPerson>;
  },
  email: string | null,
  volunteerId: string | null,
): ApprovalPerson {
  const linkedStaffId = volunteerId ? directory.staffByVolunteerId.get(volunteerId) : undefined;
  if (linkedStaffId) return directory.people.get(linkedStaffId) ?? volunteerLogger(email);
  const key = normalizeEmail(email);
  const staffId = key ? directory.staffByEmail.get(key) : undefined;
  if (staffId) return directory.people.get(staffId) ?? volunteerLogger(email);
  return volunteerLogger(email);
}

async function staffTokenFor(supabase: SupabaseClient, reviewer: Reviewer): Promise<string> {
  const { data: staff, error } = await supabase
    .from("staff")
    .select("platform_owner")
    .eq("id", reviewer.staffId)
    .single();
  if (error || !staff) throw new Error("forbidden");
  return await mintStaffToken(supabase, reviewer.staffId, Boolean(staff.platform_owner));
}

async function postYouthRepublic(
  path: string,
  staffToken: string,
  body: unknown,
): Promise<Record<string, unknown>> {
  const baseUrl = functionsUrlForModule("youth-republic");
  if (!baseUrl) throw new Error("youth_republic_unconfigured");
  const response = await fetch(`${baseUrl.replace(/\/$/, "")}/${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${staffToken}`,
    },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof payload.error === "string" ? payload.error : "youth_republic_unavailable");
  return payload;
}

async function loadHours(
  staffToken: string,
  organizationId: string,
  ids: string[],
): Promise<RemoteHour[]> {
  const body = await postYouthRepublic("list-activity-hours", staffToken, {
    organizationId,
    ids,
    limit: ids.length,
  });
  const activity = Array.isArray(body.activity) ? body.activity : [];
  return activity.map((row: Record<string, unknown>) => ({
    id: String(row.id),
    volunteerId: asText(row.volunteerId),
    volunteerEmail: asText(row.volunteerEmail),
    chapterId: asText(row.chapterId),
  }));
}

async function loadDirectory(
  supabase: SupabaseClient,
  organizationId: string,
  callerStaffId: string,
  loggerEmails: string[],
  loggerVolunteerIds: string[],
): Promise<{
  people: Map<string, ApprovalPerson>;
  staffByEmail: Map<string, string>;
  staffByVolunteerId: Map<string, string>;
  chapters: ChapterCityRow[];
}> {
  const { data: callerRow, error: callerError } = await supabase
    .from("staff")
    .select("id, email, platform_owner, status, youth_republic_volunteer_id")
    .eq("id", callerStaffId)
    .single();
  if (callerError || !callerRow) throw new Error("forbidden");

  const emails = [...new Set(loggerEmails.map((email) => email.trim()).filter(Boolean))];
  const matched: StaffApprovalRow[] = [];
  if (emails.length > 0) {
    const lookups = await Promise.all(emails.map(async (email) => {
      const { data, error } = await supabase
        .from("staff")
        .select("id, email, platform_owner, status, youth_republic_volunteer_id")
        .ilike("email", email.replace(/[%_]/g, (char) => `\\${char}`));
      if (error) throw error;
      return (data ?? []).map(staffRow);
    }));
    for (const rows of lookups) matched.push(...rows);
  }

  const volunteerIds = [...new Set(loggerVolunteerIds)];
  if (volunteerIds.length > 0) {
    const { data, error } = await supabase
      .from("staff")
      .select("id, email, platform_owner, status, youth_republic_volunteer_id")
      .in("youth_republic_volunteer_id", volunteerIds);
    if (error) throw error;
    matched.push(...(data ?? []).map(staffRow));
  }

  const staffRows = dedupeStaff([staffRow(callerRow), ...matched]);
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
    const { data, error } = await supabase.from("roles").select("id, name, modules(key)").in("id", roleIds);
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

  const people = new Map<string, ApprovalPerson>();
  const staffByEmail = new Map<string, string>();
  const staffByVolunteerId = new Map<string, string>();
  for (const staff of staffRows) {
    people.set(
      staff.id,
      approvalPersonFromRecords(staff, orgRoles, assignmentRows, roles, chapters),
    );
    const email = normalizeEmail(staff.email);
    if (email) staffByEmail.set(email, staff.id);
    if (staff.volunteerId) staffByVolunteerId.set(staff.volunteerId, staff.id);
  }
  return { people, staffByEmail, staffByVolunteerId, chapters };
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

function dedupeStaff(rows: StaffApprovalRow[]): StaffApprovalRow[] {
  const seen = new Set<string>();
  const result: StaffApprovalRow[] = [];
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    result.push(row);
  }
  return result;
}
