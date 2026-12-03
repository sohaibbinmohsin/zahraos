import type { CapabilityGrid } from "./capabilityMap";
import { IMPERSONATION_HEADER } from "./impersonationPolicy";
import { readActiveImpersonationToken } from "./impersonationSession";

// Auth admin calls (create, delete, or replace a sign-in) keep running on the
// server after a short client abort. Eight seconds is enough for a read and
// too short for those calls, which is how a member can be created while the
// admin never receives the temporary password ("signal timed out").
const AUTH_ADMIN_FUNCTIONS = new Set([
  "invite-staff-member",
  "remove-staff-member",
  "issue-staff-temporary-password",
]);

// Generous limits: many admins are on slow or unstable connections.
const DEFAULT_TIMEOUT_MS = 30_000;
const SLOW_TIMEOUT_MS = 120_000;

export class RequestTimeoutError extends Error {
  constructor() {
    super("The request timed out before the server finished. Refresh the page and check whether the change was saved.");
    this.name = "RequestTimeoutError";
  }
}

function timeoutSignal(name: string): AbortSignal {
  const ms = AUTH_ADMIN_FUNCTIONS.has(name) ? SLOW_TIMEOUT_MS : DEFAULT_TIMEOUT_MS;
  return AbortSignal.timeout(ms);
}

function rethrowRequestFailure(err: unknown): never {
  if (
    (err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError")) ||
    (err instanceof Error && /signal timed out|aborted due to timeout/i.test(err.message))
  ) {
    throw new RequestTimeoutError();
  }
  throw err;
}

function functionHeaders(accessToken: string): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${accessToken}`,
  };
  const impersonation = readActiveImpersonationToken();
  if (impersonation) headers[IMPERSONATION_HEADER] = impersonation;
  return headers;
}

async function callFunction<TResponse>(
  name: string,
  body: unknown,
  accessToken: string,
): Promise<TResponse> {
  const baseUrl = process.env.NEXT_PUBLIC_FUNCTIONS_URL;
  if (!baseUrl) {
    throw new Error("NEXT_PUBLIC_FUNCTIONS_URL is not set");
  }

  const isPlatformChapterAction =
    name === "list-chapters" ||
    name === "update-chapter" ||
    name === "list-chapter-team-members";

  const isPlatformRoleAction =
    name === "create-custom-role" ||
    name === "update-custom-role" ||
    name === "delete-custom-role";

  const isPlatformAuthAction = name === "set-password";
  const isPlatformAuditAction = name === "list-audit-logs";

  const isPlatformLocalAction =
    isPlatformChapterAction || isPlatformRoleAction || isPlatformAuthAction || isPlatformAuditAction;

  const isVitestMock = typeof process !== "undefined" && process.env.NODE_ENV === "test";

  if (!isVitestMock && typeof window !== "undefined" && isPlatformLocalAction) {
    try {
      const localRes = await fetch(`/api/platform/${name}`, {
        method: "POST",
        headers: functionHeaders(accessToken),
        body: JSON.stringify(body),
        signal: timeoutSignal(name),
      });
      if (localRes.ok) {
        return (await localRes.json()) as TResponse;
      }
      const errData = await localRes.json().catch(() => ({}));
      throw new Error(errData?.error ?? "request_failed");
    } catch (err) {
      rethrowRequestFailure(err);
    }
  }

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/${name}`, {
      method: "POST",
      headers: functionHeaders(accessToken),
      body: JSON.stringify(body),
      signal: timeoutSignal(name),
    });
  } catch (err) {
    if (typeof window !== "undefined" && isPlatformLocalAction) {
      const localRes = await fetch(`/api/platform/${name}`, {
        method: "POST",
        headers: functionHeaders(accessToken),
        body: JSON.stringify(body),
        signal: timeoutSignal(name),
      });
      if (localRes.ok) {
        return (await localRes.json()) as TResponse;
      }
    }
    rethrowRequestFailure(err);
  }

  // If remote returns 403 or 404 and we are in the browser, fallback to Next.js route handler
  if (!response.ok && typeof window !== "undefined" && isPlatformLocalAction) {
    try {
      const localRes = await fetch(`/api/platform/${name}`, {
        method: "POST",
        headers: functionHeaders(accessToken),
        body: JSON.stringify(body),
        signal: timeoutSignal(name),
      });
      if (localRes.ok) {
        return (await localRes.json()) as TResponse;
      }
    } catch {
      // Fall through to error response below
    }
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 404 && (!data || !data.error)) {
      throw new Error("not_found");
    }
    throw new Error(data?.error ?? "request_failed");
  }
  return data as TResponse;
}

export interface SetPasswordPayload {
  newPassword: string;
}
export interface SetPasswordResponse {
  staffId: string;
}
export function setPassword(payload: SetPasswordPayload, accessToken: string) {
  return callFunction<SetPasswordResponse>("set-password", payload, accessToken);
}

export interface CreateOrganizationPayload {
  name: string;
  slug: string;
}
export interface CreateOrganizationResponse {
  organizationId: string;
}
export function createOrganization(payload: CreateOrganizationPayload, accessToken: string) {
  return callFunction<CreateOrganizationResponse>("create-organization", payload, accessToken);
}

export interface UpdateOrganizationPayload {
  organizationId: string;
  name: string;
  brandColor?: string | null;
  logoUrl?: string | null;
  faviconUrl?: string | null;
  about?: string | null;
}
export interface UpdateOrganizationResponse {
  enabledModuleKeys: string[];
}
export function updateOrganization(payload: UpdateOrganizationPayload, accessToken: string) {
  return callFunction<UpdateOrganizationResponse>("update-organization", payload, accessToken);
}

export interface EnableModulePayload {
  organizationId: string;
  moduleKey: string;
}
export interface EnableModuleResponse {
  moduleKey: string;
}
export function enableModule(payload: EnableModulePayload, accessToken: string) {
  return callFunction<EnableModuleResponse>("enable-module", payload, accessToken);
}

export interface AssignStaffOrgRolePayload {
  staffId: string;
  organizationId: string;
  orgTier: "admin" | "super_admin";
}
export interface AssignStaffOrgRoleResponse {
  staffId: string;
}
export function assignStaffOrgRole(payload: AssignStaffOrgRolePayload, accessToken: string) {
  return callFunction<AssignStaffOrgRoleResponse>("assign-staff-org-role", payload, accessToken);
}

export interface RoleAssignmentInput {
  roleId: string;
  scopeKind: "org_wide" | "chapter";
  chapterId?: string | null;
  scopeLabel: string;
}

export type RoleAssignmentPayload = RoleAssignmentInput;

export interface InviteStaffMemberPayload {
  organizationId: string;
  fullName: string;
  email: string;
  phone?: string;
  roles: RoleAssignmentPayload[];
  expiresAt?: string | null;
  youthRepublicVolunteerCode?: string | null;
}
export interface InviteStaffMemberResponse {
  staffId: string;
  invitationId: string;
  /** One-time password to hand to the new member; they must reset it on first login. */
  temporaryPassword: string;
}
export function inviteStaffMember(payload: InviteStaffMemberPayload, accessToken: string) {
  return callFunction<InviteStaffMemberResponse>("invite-staff-member", payload, accessToken);
}

export interface IssueStaffTemporaryPasswordPayload {
  staffId: string;
  organizationId: string;
}
export interface IssueStaffTemporaryPasswordResponse {
  staffId: string;
  temporaryPassword: string;
}
export function issueStaffTemporaryPassword(
  payload: IssueStaffTemporaryPasswordPayload,
  accessToken: string,
) {
  return callFunction<IssueStaffTemporaryPasswordResponse>(
    "issue-staff-temporary-password",
    payload,
    accessToken,
  );
}

export interface UpdateStaffAccessPayload {
  staffId: string;
  organizationId: string;
  roles: RoleAssignmentPayload[];
  status: "active" | "invited" | "deactivated";
  expiresAt?: string | null;
  youthRepublicVolunteerCode?: string | null;
}
export interface UpdateStaffAccessResponse { staffId: string }
export function updateStaffAccess(payload: UpdateStaffAccessPayload, accessToken: string) {
  return callFunction<UpdateStaffAccessResponse>("update-staff-access", payload, accessToken);
}

export interface RemoveStaffMemberPayload { staffId: string; organizationId: string }
export interface RemoveStaffMemberResponse { staffId: string }
export function removeStaffMember(payload: RemoveStaffMemberPayload, accessToken: string) {
  return callFunction<RemoveStaffMemberResponse>("remove-staff-member", payload, accessToken);
}

export interface CreateCustomRolePayload {
  organizationId: string;
  moduleId: string;
  name: string;
  description: string;
  capabilities: CapabilityGrid;
}
export interface CreateCustomRoleResponse { roleId: string }
export function createCustomRole(payload: CreateCustomRolePayload, accessToken: string) {
  return callFunction<CreateCustomRoleResponse>("create-custom-role", payload, accessToken);
}

export interface UpdateCustomRolePayload {
  roleId: string;
  name: string;
  description: string;
  capabilities: CapabilityGrid;
}
export interface UpdateCustomRoleResponse { roleId: string }
export function updateCustomRole(payload: UpdateCustomRolePayload, accessToken: string) {
  return callFunction<UpdateCustomRoleResponse>("update-custom-role", payload, accessToken);
}

export interface DeleteCustomRolePayload { roleId: string }
export interface DeleteCustomRoleResponse { roleId: string }
export function deleteCustomRole(payload: DeleteCustomRolePayload, accessToken: string) {
  return callFunction<DeleteCustomRoleResponse>("delete-custom-role", payload, accessToken);
}

export interface DeactivateStaffPayload {
  targetStaffId: string;
}
export interface DeactivateStaffResponse {
  staffId: string;
}
export function deactivateStaff(payload: DeactivateStaffPayload, accessToken: string) {
  return callFunction<DeactivateStaffResponse>("deactivate-staff", payload, accessToken);
}

export interface ChapterRow {
  id: string;
  name: string;
  city: string | null;
  status: string;
  logoUrl?: string | null;
  about?: string | null;
}
export function listChapters(payload: { organizationId: string }, accessToken: string) {
  return callFunction<{ chapters: ChapterRow[] }>("list-chapters", payload, accessToken);
}
export function createChapter(
  payload: { organizationId: string; name: string; city?: string },
  accessToken: string,
) {
  return callFunction<{ chapterId: string }>("create-chapter", payload, accessToken);
}

export interface ChapterTeamMemberPayload {
  volunteerCode: string;
  fullName: string;
  email?: string | null;
  avatarUrl?: string | null;
  designation: string;
  term?: string | null;
  status: "active" | "alumni";
}

export interface UpdateChapterPayload {
  chapterId: string;
  name?: string;
  city?: string | null;
  status?: "active" | "inactive";
  logoUrl?: string | null;
  about?: string | null;
  teamMembers?: ChapterTeamMemberPayload[];
}

export type UpdateChapterInput = UpdateChapterPayload;

export function updateChapter(
  payload: UpdateChapterPayload,
  accessToken: string,
) {
  return callFunction<{ chapterId: string }>("update-chapter", payload, accessToken);
}

export interface ChapterTeamMemberRow {
  id: string;
  chapterId: string;
  volunteerCode: string;
  fullName: string;
  email: string | null;
  avatarUrl: string | null;
  designation: string;
  term: string | null;
  status: "active" | "alumni";
  createdAt?: string;
  createdBy?: string | null;
}

export function listChapterTeamMembers(
  payload: { chapterId: string },
  accessToken: string,
) {
  return callFunction<{ teamMembers: ChapterTeamMemberRow[] }>(
    "list-chapter-team-members",
    payload,
    accessToken,
  );
}

export interface LookupYouthRepublicMemberPayload {
  organizationId: string;
  youthRepublicId: string;
}

export interface YouthRepublicMemberLookupResult {
  volunteerCode: string;
  fullName: string;
  email: string | null;
  avatarUrl: string | null;
}

export async function lookupYouthRepublicMember(
  payload: LookupYouthRepublicMemberPayload,
  accessToken: string,
): Promise<YouthRepublicMemberLookupResult> {
  const baseUrl =
    process.env.NEXT_PUBLIC_YOUTH_REPUBLIC_FUNCTIONS_URL ||
    process.env.NEXT_PUBLIC_FUNCTIONS_URL;
  if (!baseUrl) {
    throw new Error("NEXT_PUBLIC_YOUTH_REPUBLIC_FUNCTIONS_URL is not set");
  }

  const response = await fetch(`${baseUrl}/lookup-youth-republic-member`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 404 || data?.error === "volunteer_not_found") {
      throw new Error("volunteer_not_found");
    }
    // youth-republic returns 422 volunteer_pending_verification for both
    // pending_verification and rejected. Neither is a verified member.
    throw new Error(data?.error ?? "request_failed");
  }
  return data as YouthRepublicMemberLookupResult;
}

export interface SearchYouthRepublicMembersPayload {
  organizationId: string;
  query: string;
  limit?: number;
}

export async function searchYouthRepublicMembers(
  payload: SearchYouthRepublicMembersPayload,
  accessToken: string,
): Promise<{ members: YouthRepublicMemberLookupResult[] }> {
  const baseUrl =
    process.env.NEXT_PUBLIC_YOUTH_REPUBLIC_FUNCTIONS_URL ||
    process.env.NEXT_PUBLIC_FUNCTIONS_URL;
  if (!baseUrl) {
    throw new Error("NEXT_PUBLIC_YOUTH_REPUBLIC_FUNCTIONS_URL is not set");
  }

  const response = await fetch(`${baseUrl}/lookup-youth-republic-member`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error ?? "request_failed");
  }
  return data as { members: YouthRepublicMemberLookupResult[] };
}

export interface RequestPublicAssetUploadPayload {
  domain: "avatar" | "logo" | "opportunity_cover";
  contentType: string;
  fileName?: string;
}

export interface RequestPublicAssetUploadResponse {
  uploadUrl: string;
  publicUrl: string;
  objectKey: string;
}

export async function requestPublicAssetUpload(
  payload: RequestPublicAssetUploadPayload,
  accessToken: string,
): Promise<RequestPublicAssetUploadResponse> {
  const baseUrl =
    process.env.NEXT_PUBLIC_YOUTH_REPUBLIC_FUNCTIONS_URL ||
    process.env.NEXT_PUBLIC_FUNCTIONS_URL;
  if (!baseUrl) {
    throw new Error("NEXT_PUBLIC_YOUTH_REPUBLIC_FUNCTIONS_URL is not set");
  }

  const response = await fetch(`${baseUrl}/upload-public-asset`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error ?? "request_failed");
  }
  return data as RequestPublicAssetUploadResponse;
}

export interface ListAuditLogsPayload {
  organizationId: string;
}

export interface HoursApprovalDecision {
  id: string;
  canApprove: boolean;
}

export function decideHoursApproval(
  payload: { organizationId: string; activityHoursIds: string[] },
  accessToken: string,
) {
  return callFunction<{ decisions: HoursApprovalDecision[]; volunteerIdRequired?: boolean }>(
    "hours-approval",
    { ...payload, mode: "decide" },
    accessToken,
  );
}

export function commitHoursApproval(
  payload: {
    organizationId: string;
    activityHoursId: string;
    decision: "verified" | "rejected";
    hoursVerified?: number;
    rejectionReason?: string;
  },
  accessToken: string,
) {
  return callFunction<{ activityHoursId: string }>(
    "hours-approval",
    { ...payload, mode: "commit" },
    accessToken,
  );
}

export async function listAuditLogs(
  payload: ListAuditLogsPayload,
  accessToken: string,
): Promise<{ rows: any[] }> {
  return callFunction<{ rows: any[] }>("list-audit-logs", payload, accessToken);
}
