import { decodeJwtPayload, tokenClaimsBlockWrites } from "./impersonationPolicy";

export interface StaffTokenClaims {
  actorType: string;
  staffId: string;
  platformOwner: boolean;
  /** Staff JWT claim. Minted for the platform owner and for staff flagged can_verify_identity. */
  canVerifyIdentity: boolean;
  orgRoles: { organizationId: string }[];
  moduleAccess: {
    organizationId: string;
    module: string;
    permissions: string[];
    chapterScopes?: Record<string, string[]>;
    canPublishDrivesDirectly?: boolean;
    canReviewDrives?: boolean;
  }[];
  /** Present on a view-as token. Ordinary staff tokens leave these unset. */
  impersonating?: boolean;
  writesBlocked?: boolean;
  impersonatorStaffId?: string | null;
  impersonationId?: string | null;
  impersonationExpiresAt?: string | null;
  expiresAtUnix?: number | null;
}

export async function fetchStaffToken(platformAccessToken: string): Promise<string> {
  const baseUrl = process.env.NEXT_PUBLIC_FUNCTIONS_URL;
  if (!baseUrl) {
    throw new Error("NEXT_PUBLIC_FUNCTIONS_URL is not set");
  }

  const response = await fetch(`${baseUrl}/mint-staff-token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${platformAccessToken}`,
    },
    body: JSON.stringify({}),
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error ?? "request_failed");
  }
  return data.token as string;
}

export function decodeStaffTokenClaims(token: string): StaffTokenClaims {
  const payload = decodeJwtPayload(token);
  if (!payload) throw new Error("invalid_staff_token");
  const impersonating = tokenClaimsBlockWrites(payload);
  // View-as tokens are minted with can_verify_identity false. Ignore the claim
  // if it is still present so the identity queue stays hidden while impersonating.
  const canVerifyIdentity = !impersonating && payload.can_verify_identity === true;

  return {
    actorType: String(payload.actor_type ?? "staff"),
    staffId: String(payload.staff_id ?? ""),
    platformOwner: Boolean(payload.platform_owner),
    canVerifyIdentity,
    impersonating,
    writesBlocked: impersonating,
    impersonatorStaffId: typeof payload.impersonator_staff_id === "string" ? payload.impersonator_staff_id : null,
    impersonationId: typeof payload.impersonation_id === "string" ? payload.impersonation_id : null,
    impersonationExpiresAt: typeof payload.impersonation_expires_at === "string" ? payload.impersonation_expires_at : null,
    expiresAtUnix: typeof payload.exp === "number" ? payload.exp : null,
    orgRoles: Array.isArray(payload.org_roles)
      ? (payload.org_roles as Array<Record<string, unknown>>).map((r) => ({
        organizationId: String(r.organization_id),
      }))
      : [],
    moduleAccess: Array.isArray(payload.module_access)
      ? (payload.module_access as Array<Record<string, unknown>>).map((m) => ({
        organizationId: String(m.organization_id),
        module: String(m.module),
        permissions: Array.isArray(m.permissions) ? (m.permissions as unknown[]).map(String) : [],
        chapterScopes:
          m.chapter_scopes && typeof m.chapter_scopes === "object"
            ? Object.fromEntries(
                Object.entries(m.chapter_scopes as Record<string, unknown>).map(([k, v]) => [
                  k,
                  Array.isArray(v) ? (v as unknown[]).map(String) : [],
                ]),
              )
            : undefined,
        ...(typeof m.can_publish_drives_directly === "boolean"
          ? { canPublishDrivesDirectly: !impersonating && m.can_publish_drives_directly }
          : {}),
        ...(typeof m.can_review_drives === "boolean"
          ? { canReviewDrives: !impersonating && Boolean(m.can_review_drives) }
          : {}),
      }))
      : [],
  };
}
