import { SupabaseClient } from "@supabase/supabase-js";
import { actorName, writeAuditLog } from "../_shared/auditLog.ts";
import { assertCallerIsOrgAdminOrAbove } from "../_shared/orgAdminAuthz.ts";
import {
  EMAIL_ALREADY_REGISTERED,
  isEmailAlreadyRegistered,
  prepareEmailForNewStaffAccount,
} from "../_shared/staffIdentity.ts";
import { temporaryPassword } from "../_shared/temporaryPassword.ts";
import { resolveYouthRepublicVolunteer, volunteerLinkError } from "../_shared/youthRepublicVolunteer.ts";

export interface RoleAssignmentInput {
  roleId: string;
  scopeKind: "org_wide" | "chapter";
  chapterId?: string | null;
  scopeLabel: string;
}

export interface InviteStaffMemberInput {
  organizationId: string;
  fullName: string;
  email: string;
  phone?: string;
  roles: RoleAssignmentInput[];
  expiresAt?: string | null;
  youthRepublicVolunteerCode?: string | null;
  /** @deprecated no email/2FA flow — accepted for backward compatibility, ignored. */
  sendActivationEmail?: boolean;
  /** @deprecated ignored. */
  enforce2fa?: boolean;
}

export async function inviteStaffMember(
  supabase: SupabaseClient,
  callerStaffId: string,
  callerPlatformOwner: boolean,
  input: InviteStaffMemberInput,
): Promise<{ staffId: string; invitationId: string; temporaryPassword: string }> {
  await assertCallerIsOrgAdminOrAbove(supabase, callerStaffId, callerPlatformOwner, input.organizationId);

  const email = input.email?.trim() ?? "";
  if (!input.fullName?.trim() || !email) throw new Error("missing_fields");
  if (!input.roles?.length) throw new Error("no_roles");

  const { data: orgModule } = await supabase.from("org_modules")
    .select("module_id").eq("organization_id", input.organizationId)
    .eq("module_id", (await moduleId(supabase))).maybeSingle();
  if (!orgModule) throw new Error("module_not_enabled");
  const modId = orgModule.module_id as string;

  const roleIds = [...new Set(input.roles.map((r) => r.roleId))];
  const { data: validRoles } = await supabase.from("roles").select("id, name")
    .eq("organization_id", input.organizationId).eq("module_id", modId).in("id", roleIds);
  if ((validRoles ?? []).length !== roleIds.length) throw new Error("role_not_available");

  const roleNameById = new Map<string, string>();
  for (const r of validRoles ?? []) {
    roleNameById.set(r.id, r.name);
  }

  for (const r of input.roles) {
    const roleName = roleNameById.get(r.roleId);
    if (roleName === "Super Admin" && (r.scopeKind === "chapter" || r.chapterId)) {
      throw new Error("super_admin_cannot_be_scoped");
    }
  }

  const volunteer = await linkedVolunteer(supabase, callerStaffId, callerPlatformOwner, input.organizationId, input.youthRepublicVolunteerCode);

  const tempPassword = temporaryPassword();
  // Drops a banned auth user left behind by a previous remove, and refuses
  // when a live account already holds this email.
  await prepareEmailForNewStaffAccount(supabase, email);
  const { data: authUser, error: authError } = await supabase.auth.admin.createUser({
    email, password: tempPassword, email_confirm: true,
  });
  if (authError || !authUser.user) {
    if (authError && isEmailAlreadyRegistered(authError)) throw new Error(EMAIL_ALREADY_REGISTERED);
    throw authError ?? new Error("failed_to_create_auth_user");
  }

  // Active straight away — the member signs in with the temporary password and
  // is forced to set their own on first login (must_change_password → the
  // /set-password redirect in middleware).
  const { data: staff, error: staffError } = await supabase.from("staff").insert({
    auth_user_id: authUser.user.id, full_name: input.fullName, email,
    status: "active", must_change_password: true, expires_at: input.expiresAt ?? null,
    youth_republic_volunteer_id: volunteer?.volunteerId ?? null,
    youth_republic_volunteer_code: volunteer?.volunteerCode ?? null,
  }).select("id").single();
  if (staffError) {
    if (staffError.code === "23505" && /email/i.test(staffError.message ?? "")) {
      throw new Error(EMAIL_ALREADY_REGISTERED);
    }
    if (staffError.code === "23505" && /youth_republic_volunteer/i.test(staffError.message ?? "")) {
      throw new Error("That Youth Republic id is already linked to another team member.");
    }
    throw staffError;
  }

  const { error: assignError } = await supabase.from("staff_role_assignments").insert(
    input.roles.map((r) => ({
      staff_id: staff.id, organization_id: input.organizationId, module_id: modId, role_id: r.roleId,
      scope_kind: r.scopeKind, chapter_id: r.scopeKind === "chapter" ? r.chapterId : null,
      scope_label: r.scopeLabel, created_by: callerStaffId,
    })),
  );
  if (assignError) throw assignError;

  // Sync staff_org_roles tier if assigned Super Admin (org-wide) or Org Admin (org-wide)
  let targetTier: "super_admin" | "admin" | null = null;
  const hasSuperAdminOrgWide = input.roles.some(
    (r) => roleNameById.get(r.roleId) === "Super Admin" && r.scopeKind === "org_wide"
  );
  const hasOrgAdminOrgWide = input.roles.some(
    (r) => roleNameById.get(r.roleId) === "Org Admin" && r.scopeKind === "org_wide"
  );

  if (hasSuperAdminOrgWide) {
    targetTier = "super_admin";
  } else if (hasOrgAdminOrgWide) {
    targetTier = "admin";
  }

  if (targetTier) {
    const { error: tierError } = await supabase.from("staff_org_roles").upsert(
      {
        staff_id: staff.id,
        organization_id: input.organizationId,
        org_tier: targetTier,
      },
      { onConflict: "staff_id,organization_id" },
    );
    if (tierError) throw tierError;
  }

  // Kept as an audit trail of who added whom. No email/token flow any more.
  const { data: invite, error: inviteError } = await supabase.from("staff_invitations").insert({
    organization_id: input.organizationId, staff_id: staff.id, email,
    full_name: input.fullName, phone: input.phone ?? null, enforce_2fa: false,
    send_activation_email: false, token_hash: null, invited_by: callerStaffId,
    status: "accepted", accepted_at: new Date().toISOString(),
  }).select("id").single();
  if (inviteError) throw inviteError;

  await writeAuditLog(supabase, {
    organizationId: input.organizationId,
    actorStaffId: callerStaffId,
    actorName: await actorName(supabase, callerStaffId),
    action: "Member Added",
    entityType: "staff",
    entityId: staff.id,
    summary: `Added ${input.fullName} (${input.roles.map((r) => `${r.scopeLabel}`).join(", ")})`,
    scopeLabel: input.roles.map((r) => r.scopeLabel).join(", "),
  });

  return { staffId: staff.id, invitationId: invite.id, temporaryPassword: tempPassword };
}

async function linkedVolunteer(
  supabase: SupabaseClient,
  callerStaffId: string,
  callerPlatformOwner: boolean,
  organizationId: string,
  volunteerCode: string | null | undefined,
) {
  const code = volunteerCode?.trim();
  if (!code) return null;
  try {
    return await resolveYouthRepublicVolunteer(supabase, callerStaffId, callerPlatformOwner, organizationId, code);
  } catch (error) {
    throw volunteerLinkError(error);
  }
}

async function moduleId(supabase: SupabaseClient): Promise<string> {
  const { data } = await supabase.from("modules").select("id").eq("key", "youth-republic").single();
  return data!.id as string;
}
