/**
 * Rules for platform-owner "View as" sessions.
 *
 * The owner's Supabase Auth session is never replaced. start-impersonation
 * mints a staff JWT for the target (see mint-staff-token) and this module
 * decides when that token must be refused, how long it may live, and which
 * calls count as writes.
 *
 * Volunteer accounts live in the youth-republic Supabase project and are not
 * covered here.
 */

export const IMPERSONATION_DEFAULT_TTL_SECONDS = 30 * 60;
export const IMPERSONATION_MAX_TTL_SECONDS = 30 * 60;
export const IMPERSONATION_COOKIE = "zos_impersonation";
export const IMPERSONATION_STORAGE_KEY = "zahraos.impersonation";
export const IMPERSONATION_HEADER = "x-zahra-impersonation";

const SAFE_HTTP_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** Youth Republic staff functions that change data. Reads are not in this set. */
export const YOUTH_REPUBLIC_WRITE_FUNCTIONS = new Set([
  "create-opportunity",
  "update-opportunity",
  "update-opportunity-form",
  "delete-opportunity",
  "verify-volunteer",
  "decide-application",
  "verify-hours",
  "bulk-assign-hours",
  "update-participation-status",
  "enroll-participant",
]);

/** Next.js /api/platform actions that change data. */
export const PLATFORM_API_WRITE_ACTIONS = new Set([
  "set-password",
  "update-partner-inquiry",
  "update-chapter",
  "create-custom-role",
  "update-custom-role",
  "delete-custom-role",
]);

export interface ImpersonationActor {
  staffId: string;
  platformOwner: boolean;
}

export interface ImpersonationTarget {
  id: string;
  fullName: string;
  email: string;
  platformOwner: boolean;
  status: string;
  expiresAt: string | null;
}

export interface ImpersonationLogRow {
  actor_staff_id: string;
  target_staff_id: string;
  reason: string;
  started_at: string;
  expires_at: string;
  ip: string | null;
  user_agent: string | null;
}

export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length < 2 || !parts[1]) return null;
  try {
    const segment = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = segment + "=".repeat((4 - (segment.length % 4)) % 4);
    const payload = JSON.parse(atob(padded)) as unknown;
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
    return payload as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function tokenClaimsBlockWrites(payload: Record<string, unknown> | null | undefined): boolean {
  if (!payload) return false;
  return payload.writes_blocked === true
    || payload.impersonating === true
    || payload.actor_type === "impersonation";
}

/**
 * An impersonation token with no expiry is treated as already expired.
 * The hard stop is the earlier of JWT `exp` and `impersonation_expires_at`.
 */
export function isImpersonationTokenExpired(payload: Record<string, unknown>, now = Date.now()): boolean {
  if (!tokenClaimsBlockWrites(payload)) return false;
  const times: number[] = [];
  if (typeof payload.exp === "number" && Number.isFinite(payload.exp)) times.push(payload.exp * 1000);
  if (typeof payload.impersonation_expires_at === "string") {
    const parsed = Date.parse(payload.impersonation_expires_at);
    if (Number.isFinite(parsed)) times.push(parsed);
  }
  if (times.length === 0) return true;
  return now >= Math.min(...times);
}

export function bearerBlocksWrites(token: string | null | undefined, now = Date.now()): boolean {
  if (!token) return false;
  const payload = decodeJwtPayload(token);
  if (!tokenClaimsBlockWrites(payload)) return false;
  return !isImpersonationTokenExpired(payload!, now);
}

export function normalizeImpersonationReason(reason: unknown): string {
  if (typeof reason !== "string") throw new Error("reason_required");
  const trimmed = reason.trim();
  if (!trimmed) throw new Error("reason_required");
  if (trimmed.length > 1000) throw new Error("reason_too_long");
  return trimmed;
}

/** `ttlSeconds` omitted means 30 minutes. Anything longer than that is rejected. */
export function resolveImpersonationTtlSeconds(requested: unknown): number {
  if (requested === undefined || requested === null || requested === "") {
    return IMPERSONATION_DEFAULT_TTL_SECONDS;
  }
  const seconds = typeof requested === "number" ? requested : Number(requested);
  if (!Number.isFinite(seconds) || seconds <= 0) throw new Error("invalid_ttl");
  if (seconds > IMPERSONATION_MAX_TTL_SECONDS) throw new Error("ttl_exceeds_hard_expiry");
  return Math.floor(seconds);
}

export function assertMayStartImpersonation(
  actor: ImpersonationActor,
  target: ImpersonationTarget,
  now = Date.now(),
): void {
  if (!actor.platformOwner) throw new Error("forbidden");
  if (actor.staffId === target.id) throw new Error("cannot_impersonate_self");
  if (target.platformOwner) throw new Error("cannot_impersonate_platform_owner");
  if (target.status !== "active") throw new Error("target_inactive");
  if (target.expiresAt && Date.parse(target.expiresAt) <= now) throw new Error("target_inactive");
}

export function buildImpersonationLogRow(input: {
  actorStaffId: string;
  targetStaffId: string;
  reason: string;
  ttlSeconds?: unknown;
  now?: Date;
  ip?: string | null;
  userAgent?: string | null;
}): ImpersonationLogRow {
  const reason = normalizeImpersonationReason(input.reason);
  const ttlSeconds = resolveImpersonationTtlSeconds(input.ttlSeconds);
  const now = input.now ?? new Date();
  return {
    actor_staff_id: input.actorStaffId,
    target_staff_id: input.targetStaffId,
    reason,
    started_at: now.toISOString(),
    expires_at: new Date(now.getTime() + ttlSeconds * 1000).toISOString(),
    ip: input.ip ?? null,
    user_agent: input.userAgent ?? null,
  };
}

export function impersonationTokenClaims(input: {
  actorStaffId: string;
  impersonationId: string;
  expiresAt: string;
}): Record<string, unknown> {
  return {
    impersonating: true,
    writes_blocked: true,
    impersonator_staff_id: input.actorStaffId,
    impersonation_id: input.impersonationId,
    impersonation_expires_at: input.expiresAt,
  };
}

export function requestClientMeta(headers: { get(name: string): string | null }): {
  ip: string | null;
  userAgent: string | null;
} {
  const forwarded = headers.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() || headers.get("x-real-ip")?.trim() || null;
  return { ip: ip || null, userAgent: headers.get("user-agent") };
}

const MUTATING_ACTIONS = new Set(["write", "update", "delete"]);

/**
 * The `:read` grant a view-as token should keep for this permission.
 * `resource:write|update|delete` becomes `resource:read` so a role that was
 * only issued the write (Chapter Lead still has `opportunities:write` and
 * not `opportunities:read`) can still open the page. Anything else is dropped.
 */
function readGrantFor(permission: string): string | null {
  const split = permission.lastIndexOf(":");
  if (split <= 0) return null;
  const resource = permission.slice(0, split);
  const action = permission.slice(split + 1);
  if (!resource) return null;
  if (action === "read") return permission;
  if (MUTATING_ACTIONS.has(action)) return `${resource}:read`;
  return null;
}

/** `null` means the grant is org-wide. A non-empty list is the chapter scope. */
function chapterScopeOf(
  scopes: Record<string, string[]> | undefined,
  permission: string,
): string[] | null {
  const listed = scopes?.[permission];
  return listed && listed.length > 0 ? listed : null;
}

/**
 * Keep a read-only copy of module access.
 *
 * Write, update, and delete grants are removed so the token cannot authorize
 * a mutation. Each of those grants is folded into the matching `:read` grant,
 * and its chapter scope comes with it. An org-wide grant stays org-wide: one
 * unrestricted key must not be narrowed to a chapter, or a view-as session
 * would see less than the person can. A write-only chapter grant becomes a
 * read grant for those same chapters, which is what opens Drives for a
 * Chapter Lead.
 */
export function toReadOnlyModuleAccess<T extends {
  permissions: string[];
  chapter_scopes?: Record<string, string[]>;
}>(entries: T[]): T[] {
  return entries.flatMap((entry) => {
    const permissions: string[] = [];
    const seen = new Set<string>();
    // `null` = org-wide. Once a key is org-wide it stays org-wide.
    const readScope = new Map<string, string[] | null>();

    for (const permission of entry.permissions) {
      const readKey = readGrantFor(permission);
      if (!readKey) continue;
      if (!seen.has(readKey)) {
        seen.add(readKey);
        permissions.push(readKey);
      }
      const scope = chapterScopeOf(entry.chapter_scopes, permission);
      const prev = readScope.get(readKey);
      if (prev === undefined) {
        readScope.set(readKey, scope === null ? null : [...scope]);
      } else if (prev === null || scope === null) {
        readScope.set(readKey, null);
      } else {
        readScope.set(readKey, [...new Set([...prev, ...scope])]);
      }
    }

    if (permissions.length === 0) return [];

    const chapter_scopes: Record<string, string[]> = {};
    for (const key of permissions) {
      const scope = readScope.get(key);
      if (scope && scope.length > 0) chapter_scopes[key] = scope;
    }

    const next: T = { ...entry, permissions };
    if (Object.keys(chapter_scopes).length > 0) next.chapter_scopes = chapter_scopes;
    else delete next.chapter_scopes;
    return [next];
  });
}

export function youthRepublicCallBlocked(functionName: string, staffToken: string): boolean {
  if (!YOUTH_REPUBLIC_WRITE_FUNCTIONS.has(functionName)) return false;
  return tokenClaimsBlockWrites(decodeJwtPayload(staffToken));
}

export function platformApiActionBlocksWrites(name: string): boolean {
  return PLATFORM_API_WRITE_ACTIONS.has(name);
}

/**
 * Middleware write block. A missing or expired cookie does not block; the
 * Edge Functions still refuse writes while a log row is open. A live
 * impersonation cookie blocks unsafe methods under /api.
 */
export function impersonationRequestBlocksWrite(
  method: string,
  pathname: string,
  cookieValue: string | undefined | null,
  now = Date.now(),
): boolean {
  if (SAFE_HTTP_METHODS.has(method.toUpperCase())) return false;
  if (!pathname.startsWith("/api/")) return false;
  if (!cookieValue) return false;
  const payload = decodeJwtPayload(cookieValue);
  if (!tokenClaimsBlockWrites(payload)) return false;
  return !isImpersonationTokenExpired(payload!, now);
}
