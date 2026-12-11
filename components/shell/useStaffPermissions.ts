"use client";

import { useCallback, useMemo } from "react";
import {
  useStaffClaims,
  useSelectedOrg,
  useOrgTier,
  useIsOrgAdminOrAbove,
} from "@/components/shell/AppShell";

export interface StaffPermissions {
  // Drive permissions
  canViewDrives: boolean;
  canCreateDrives: boolean;
  canPublishDrives: boolean;
  canPublishDrivesDirectly?: boolean;
  canReviewDrives?: boolean;

  // Applications / Triage
  canViewApplications: boolean;
  canTriageApplications: boolean;

  // Hours Verification
  canViewHours: boolean;
  canApproveHours: boolean;

  // Volunteers Directory
  canViewVolunteers: boolean;

  /**
   * Identity verification queue. Comes from the staff token claim
   * can_verify_identity, not from an org role or module permission.
   * A view-as token never has it: mint strips the claim, and this hook
   * hides the queue when the session is impersonating.
   */
  canVerifyIdentity: boolean;

  /**
   * In-person (physical) identity verification lookup & approve. Granted to
   * staff holding identity:verify_physical in the youth-republic module (and
   * central identity verifiers). Always disabled during view-as impersonation.
   */
  canVerifyIdentityPhysical?: boolean;

  // Dashboard Access
  canAccessDashboard: boolean;

  // Team & Governance
  canViewOrganization: boolean;
  canManageTeam: boolean;
  canManageOrgProfile: boolean;
  canCreateChapters: boolean;
  canEditChapter: (chapterId: string) => boolean;
  canViewInquiries: boolean;
  /** inquiries:write. Optional so existing permission fixtures stay valid. */
  canManageInquiries?: boolean;
  canManageRoles?: boolean;

  // Chapter Scope Helpers
  isChapterScoped: boolean;
  scopedChapterIds: string[] | null; // null => org-wide; array => restricted to specific chapter IDs
  hasChapterPermission: (permissionKey: string, targetChapterId?: string | null) => boolean;
}

export function useStaffPermissions(): StaffPermissions {
  const claims = useStaffClaims();
  const selectedOrgId = useSelectedOrg();
  const orgTier = useOrgTier();
  const isOrgAdminOrAbove = useIsOrgAdminOrAbove();

  const isPlatformOwner = Boolean(claims?.platformOwner);
  const isAdmin = Boolean(isOrgAdminOrAbove || isPlatformOwner);

  // Active module access for current organization and youth-republic module
  const activeAccess = useMemo(() => {
    if (!claims?.moduleAccess || claims.moduleAccess.length === 0) return null;
    if (selectedOrgId) {
      const found = claims.moduleAccess.find(
        (m) => m.organizationId === selectedOrgId && m.module === "youth-republic"
      );
      if (found) return found;
      return claims.moduleAccess.find((m) => m.organizationId === selectedOrgId) ?? null;
    }
    return (
      claims.moduleAccess.find((m) => m.module === "youth-republic") ??
      claims.moduleAccess[0] ??
      null
    );
  }, [claims?.moduleAccess, selectedOrgId]);

  const permissions = useMemo(() => {
    return activeAccess?.permissions ?? [];
  }, [activeAccess]);

  const chapterScopes = useMemo(() => {
    return activeAccess?.chapterScopes;
  }, [activeAccess]);

  const hasPerm = useCallback(
    (permKey: string) => {
      return isAdmin || permissions.includes(permKey);
    },
    [isAdmin, permissions]
  );

  // Capability derivations
  const canViewDrives = isAdmin || hasPerm("opportunities:read") || hasPerm("opportunities:write");
  const canCreateDrives = isAdmin || hasPerm("opportunities:write");
  const canPublishDrives = isAdmin || hasPerm("noticeboard:write");

  const canViewApplications = isAdmin || hasPerm("applications:read") || hasPerm("applications:update");
  const canTriageApplications = isAdmin || hasPerm("applications:update");

  const canViewHours = isAdmin || hasPerm("hours:read") || hasPerm("hours:update");
  const canApproveHours = isAdmin || hasPerm("hours:update");

  const canViewVolunteers = isAdmin || hasPerm("volunteers:read");
  const canManageTeam = isAdmin || hasPerm("team:write");
  // Not granted to org admins. The backend accepts this claim only.
  // View-as strips can_verify_identity and blocks verify-volunteer, so the
  // queue stays hidden even if a token still carries the claim.
  const canVerifyIdentity =
    claims?.canVerifyIdentity === true &&
    claims.impersonating !== true &&
    claims.writesBlocked !== true;
  const hasYouthRepublicModule = activeAccess?.module === "youth-republic";
  const canVerifyIdentityPhysical = Boolean(
    claims?.impersonating !== true &&
    claims?.writesBlocked !== true &&
    (
      canVerifyIdentity ||
      (hasYouthRepublicModule && permissions.includes("identity:verify_physical"))
    ),
  );

  // Chapter scoping derivation
  const scopedChapterIds = useMemo(() => {
    if (isAdmin) return null;
    if (!chapterScopes) return null;
    const ids = new Set<string>();
    for (const list of Object.values(chapterScopes)) {
      if (Array.isArray(list)) {
        for (const id of list) {
          if (id) ids.add(id);
        }
      }
    }
    return ids.size > 0 ? Array.from(ids) : null;
  }, [isAdmin, chapterScopes]);

  const isChapterScoped = scopedChapterIds !== null && scopedChapterIds.length > 0;

  const hasChapterPermission = useCallback(
    (permissionKey: string, targetChapterId?: string | null): boolean => {
      if (isAdmin) {
        return true;
      }
      if (!permissions.includes(permissionKey)) {
        return false;
      }
      const scopedList = chapterScopes?.[permissionKey];
      if (!scopedList || scopedList.length === 0) {
        // Not chapter-scoped on this key -> org-wide capability
        return true;
      }
      if (!targetChapterId) {
        return false;
      }
      return scopedList.includes(targetChapterId);
    },
    [isAdmin, permissions, chapterScopes]
  );

  // Dashboard Access: Unforced gating based on pure viewing capabilities
  const canAccessDashboard = Boolean(canViewDrives || canViewApplications || canViewHours || canViewVolunteers);

  // Team & Governance scoped rules
  const canViewOrganization = Boolean(
    isAdmin ||
    canManageTeam ||
    hasPerm("chapters:read") ||
    hasPerm("chapters:write")
  );
  const canManageOrgProfile = !isChapterScoped && canManageTeam;
  const canCreateChapters = !isChapterScoped && canManageTeam;
  const canEditChapter = useCallback(
    (chapterId: string) => hasChapterPermission("chapters:write", chapterId),
    [hasChapterPermission]
  );
  // Partner inquiries are org-level: grant when the inquiries permission itself
  // is org-wide (or admin), even if other permissions are chapter-scoped.
  const canViewInquiries =
    hasChapterPermission("inquiries:read") || hasChapterPermission("inquiries:write");
  const canManageInquiries = hasChapterPermission("inquiries:write");
  const canManageRoles = Boolean(
    isPlatformOwner ||
    orgTier === "super_admin" ||
    permissions.includes("roles:write")
  );

  const isImpersonating =
    claims?.impersonating === true || claims?.writesBlocked === true;
  const canPublishDrivesDirectly = Boolean(
    !isImpersonating &&
    (isPlatformOwner ||
      (activeAccess?.module === "youth-republic" &&
        activeAccess.canPublishDrivesDirectly === true))
  );
  const canReviewDrives = Boolean(
    !isImpersonating &&
    (isPlatformOwner ||
      (activeAccess?.module === "youth-republic" &&
        (activeAccess.canReviewDrives === true ||
          activeAccess.canPublishDrivesDirectly === true)))
  );

  return useMemo<StaffPermissions>(
    () => ({
      canViewDrives,
      canCreateDrives,
      canPublishDrives,
      canPublishDrivesDirectly,
      canReviewDrives,
      canViewApplications,
      canTriageApplications,
      canViewHours,
      canApproveHours,
      canViewVolunteers,
      canVerifyIdentity,
      canVerifyIdentityPhysical,
      canAccessDashboard,
      canViewOrganization,
      canManageTeam,
      canManageOrgProfile,
      canCreateChapters,
      canEditChapter,
      canViewInquiries,
      canManageInquiries,
      canManageRoles,
      isChapterScoped,
      scopedChapterIds,
      hasChapterPermission,
    }),
    [
      canViewDrives,
      canCreateDrives,
      canPublishDrives,
      canPublishDrivesDirectly,
      canReviewDrives,
      canViewApplications,
      canTriageApplications,
      canViewHours,
      canApproveHours,
      canViewVolunteers,
      canVerifyIdentity,
      canVerifyIdentityPhysical,
      canAccessDashboard,
      canViewOrganization,
      canManageTeam,
      canManageOrgProfile,
      canCreateChapters,
      canEditChapter,
      canViewInquiries,
      canManageInquiries,
      canManageRoles,
      isChapterScoped,
      scopedChapterIds,
      hasChapterPermission,
    ]
  );
}
