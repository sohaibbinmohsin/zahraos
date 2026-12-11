import { SupabaseClient } from "@supabase/supabase-js";
import { getNumericDate } from "https://deno.land/x/djwt@v3.0.2/mod.ts";
import { canPublishDrivesDirectly } from "../../../lib/driveApproval.ts";
import { MODULE_YOUTH_REPUBLIC } from "../../../lib/hoursApproval.ts";
import { toReadOnlyModuleAccess } from "../../../lib/impersonationPolicy.ts";
import { signStaffJwt } from "../_shared/staffJwt.ts";

interface ModuleAccessEntry {
  organization_id: string;
  module: string;
  permissions: string[];
  chapter_scopes?: Record<string, string[]>;
  can_publish_drives_directly?: boolean;
  can_review_drives?: boolean;
}

export interface MintStaffTokenOptions {
  /** Defaults to 60 minutes. View-as passes a shorter hard cap. */
  ttlSeconds?: number;
  actorType?: string;
  /** Drop write permissions and owner/verifier flags. Used for view-as. */
  readOnly?: boolean;
  extraClaims?: Record<string, unknown>;
}

export async function mintStaffToken(
  supabase: SupabaseClient,
  staffId: string,
  platformOwner: boolean,
  options?: MintStaffTokenOptions,
): Promise<string> {
  const { data: staffRow } = await supabase
    .from("staff")
    .select("can_verify_identity, platform_owner, status, expires_at")
    .eq("id", staffId)
    .single();
  if (
    !staffRow ||
    staffRow.status !== "active" ||
    (staffRow.expires_at && new Date(staffRow.expires_at as string).getTime() < Date.now())
  ) {
    throw new Error("unauthorized");
  }

  const { data: orgRoleRows } = await supabase
    .from("staff_org_roles")
    .select("organization_id, org_tier")
    .eq("staff_id", staffId);

  const { data: assignmentRows } = await supabase
    .from("staff_role_assignments")
    .select("organization_id, module_id, role_id, scope_kind, chapter_id")
    .eq("staff_id", staffId);

  const roleIds = [...new Set((assignmentRows ?? []).map((r) => r.role_id))];
  const roleNameMap = new Map<string, string>();
  if (roleIds.length > 0) {
    const { data: rolesData } = await supabase
      .from("roles")
      .select("id, name")
      .in("id", roleIds);
    for (const r of rolesData ?? []) {
      roleNameMap.set(r.id, r.name);
    }
  }

  // Determine unconstrained national admin orgs:
  // 1. From staff_org_roles where org_tier in ('super_admin', 'admin')
  // 2. From staff_role_assignments where roleName is 'Super Admin' (always org-wide)
  //    or 'Org Admin' with scope_kind === 'org_wide'
  const unconstrainedOrgIds = new Set<string>();

  for (const r of orgRoleRows ?? []) {
    if (r.org_tier === "super_admin" || r.org_tier === "admin") {
      unconstrainedOrgIds.add(r.organization_id as string);
    }
  }

  for (const r of assignmentRows ?? []) {
    const roleName = roleNameMap.get(r.role_id);
    if (
      roleName === "Super Admin" ||
      (roleName === "Org Admin" && r.scope_kind === "org_wide")
    ) {
      unconstrainedOrgIds.add(r.organization_id as string);
    }
  }

  const orgIds = new Set<string>([
    ...(orgRoleRows ?? []).map((r) => r.organization_id as string),
    ...(assignmentRows ?? []).map((r) => r.organization_id as string),
  ]);

  const moduleAccessMap = new Map<string, ModuleAccessEntry>();

  // `${orgId}:${moduleKey}` -> Map<permissionKey, { anyOrgWide: boolean; chapters: Set<string> }>
  const keyScopes = new Map<string, Map<string, { anyOrgWide: boolean; chapters: Set<string> }>>();
  function notePermScope(
    orgId: string,
    moduleKey: string,
    permKey: string,
    row: { scope_kind: string; chapter_id: string | null },
  ) {
    const mapKey = `${orgId}:${moduleKey}`;
    let perKey = keyScopes.get(mapKey);
    if (!perKey) {
      perKey = new Map();
      keyScopes.set(mapKey, perKey);
    }
    let cur = perKey.get(permKey);
    if (!cur) {
      cur = { anyOrgWide: false, chapters: new Set<string>() };
      perKey.set(permKey, cur);
    }
    if (row.scope_kind === "org_wide") cur.anyOrgWide = true;
    else if (row.chapter_id) cur.chapters.add(row.chapter_id);
  }

  const moduleKeyCache = new Map<string, string>();
  async function moduleKeyFor(moduleId: string): Promise<string> {
    const cached = moduleKeyCache.get(moduleId);
    if (cached) return cached;
    const { data } = await supabase.from("modules").select("key").eq("id", moduleId).single();
    const key = data!.key as string;
    moduleKeyCache.set(moduleId, key);
    return key;
  }

  function addPermissions(organizationId: string, moduleKey: string, permissions: string[]) {
    const key = `${organizationId}:${moduleKey}`;
    const existing = moduleAccessMap.get(key);
    if (existing) {
      existing.permissions = Array.from(new Set([...existing.permissions, ...permissions]));
    } else {
      moduleAccessMap.set(key, { organization_id: organizationId, module: moduleKey, permissions: [...new Set(permissions)] });
    }
  }

  // 1. For unconstrained orgs (Super Admin or National Org Admin):
  // Grant all permissions across all enabled modules unconstrained (anyOrgWide = true)
  for (const orgId of unconstrainedOrgIds) {
    const { data: enabledModules } = await supabase.from("org_modules").select("module_id").eq("organization_id", orgId);
    for (const row of enabledModules ?? []) {
      const moduleKey = await moduleKeyFor(row.module_id as string);
      const { data: perms } = await supabase
        .from("permissions")
        .select("resource, action")
        .eq("module_id", row.module_id);
      const permKeys = (perms ?? []).map((p) => `${p.resource}:${p.action}`);
      addPermissions(orgId, moduleKey, permKeys);
      for (const permKey of permKeys) {
        notePermScope(orgId, moduleKey, permKey, { scope_kind: "org_wide", chapter_id: null });
      }
    }
  }

  // 2. For all staff role assignments:
  for (const row of assignmentRows ?? []) {
    const moduleKey = await moduleKeyFor(row.module_id as string);
    const roleName = roleNameMap.get(row.role_id);

    let permissions: string[] = [];

    if (roleName === "Org Admin" && row.scope_kind === "chapter") {
      // Chapter-scoped Org Admin gets all module permissions pinned to this chapter ID
      const { data: perms } = await supabase
        .from("permissions")
        .select("resource, action")
        .eq("module_id", row.module_id);
      permissions = (perms ?? []).map((p) => `${p.resource}:${p.action}`);
    } else {
      const { data: rolePerms } = await supabase
        .from("role_permissions")
        .select("permissions(resource, action)")
        .eq("role_id", row.role_id);
      permissions = (rolePerms ?? []).map((rp) => {
        const p = rp.permissions as unknown as { resource: string; action: string };
        return `${p.resource}:${p.action}`;
      });
    }

    addPermissions(row.organization_id as string, moduleKey, permissions);
    for (const permKey of permissions) {
      notePermScope(
        row.organization_id as string,
        moduleKey,
        permKey,
        row as { scope_kind: string; chapter_id: string | null },
      );
    }
  }

  const moduleAccess = Array.from(moduleAccessMap.values()).map((entry) => {
    const perKey = keyScopes.get(`${entry.organization_id}:${entry.module}`);
    if (!perKey) return entry;
    const chapter_scopes: Record<string, string[]> = {};
    for (const [permKey, scope] of perKey) {
      if (!scope.anyOrgWide && scope.chapters.size > 0) {
        chapter_scopes[permKey] = Array.from(scope.chapters);
      }
    }
    return Object.keys(chapter_scopes).length > 0 ? { ...entry, chapter_scopes } : entry;
  });

  const readOnly = Boolean(options?.readOnly);
  const rawModuleAccessOut = readOnly ? toReadOnlyModuleAccess(moduleAccess) : moduleAccess;
  const moduleAccessOut = rawModuleAccessOut.map((entry) => {
    if (entry.module !== MODULE_YOUTH_REPUBLIC) return entry;
    if (readOnly) {
      return { ...entry, can_publish_drives_directly: false, can_review_drives: false };
    }
    const orgTier = (orgRoleRows ?? []).find((r) => r.organization_id === entry.organization_id)?.org_tier ?? null;
    const orgRoleNames = (assignmentRows ?? [])
      .filter((r) => {
        if (r.organization_id !== entry.organization_id) return false;
        const roleName = roleNameMap.get(r.role_id);
        return moduleKeyCache.get(r.module_id as string) === MODULE_YOUTH_REPUBLIC || roleName === "Super Admin";
      })
      .map((r) => roleNameMap.get(r.role_id))
      .filter((name): name is string => Boolean(name));
    const canPublish = canPublishDrivesDirectly({
      email: null,
      platformOwner: Boolean(platformOwner || staffRow?.platform_owner),
      orgTier: (orgTier as string | null) ?? null,
      roleNames: orgRoleNames,
      hasYouthRepublicAccess: true,
      volunteerId: null,
      cityLeadCities: [],
      chapterLeadChapters: [],
    });
    const canReview =
      Boolean(platformOwner || staffRow?.platform_owner) ||
      unconstrainedOrgIds.has(entry.organization_id) ||
      orgRoleNames.includes("Super Admin") ||
      orgRoleNames.includes("Org Admin") ||
      orgRoleNames.includes("City Lead");
    return {
      ...entry,
      can_publish_drives_directly: canPublish,
      can_review_drives: canReview,
    };
  });
  const claims: Record<string, unknown> = {
    exp: getNumericDate(options?.ttlSeconds ?? 60 * 60),
    actor_type: options?.actorType ?? "staff",
    staff_id: staffId,
    platform_owner: readOnly ? false : platformOwner,
    can_verify_identity: readOnly ? false : Boolean(staffRow?.can_verify_identity || staffRow?.platform_owner),
    org_roles: Array.from(orgIds).map((organizationId) => ({ organization_id: organizationId })),
    module_access: moduleAccessOut,
    ...options?.extraClaims,
  };
  if (readOnly) {
    claims.platform_owner = false;
    claims.can_verify_identity = false;
    claims.writes_blocked = true;
  }
  return await signStaffJwt(claims);
}
