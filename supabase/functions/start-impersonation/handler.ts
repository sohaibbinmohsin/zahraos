import { SupabaseClient } from "@supabase/supabase-js";
import {
  assertMayStartImpersonation,
  buildImpersonationLogRow,
  impersonationTokenClaims,
  normalizeImpersonationReason,
  resolveImpersonationTtlSeconds,
  type ImpersonationTarget,
} from "../../../lib/impersonationPolicy.ts";
import { mintStaffToken, type MintStaffTokenOptions } from "../mint-staff-token/handler.ts";

export interface ImpersonationCaller {
  staffId: string;
  platformOwner: boolean;
}

export interface StartImpersonationInput {
  targetStaffId?: unknown;
  reason?: unknown;
  ttlSeconds?: unknown;
}

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}

type Minter = (
  supabase: SupabaseClient,
  staffId: string,
  platformOwner: boolean,
  options?: MintStaffTokenOptions,
) => Promise<string>;

/**
 * Mint a short-lived read-only staff JWT for `targetStaffId`.
 *
 * The caller's Supabase password session is not replaced, and this function
 * never reads or writes anyone's password. The log row is inserted before
 * the token is minted. If minting fails, that row is closed so it cannot
 * keep blocking the owner.
 */
export async function startImpersonation(
  supabase: SupabaseClient,
  caller: ImpersonationCaller,
  input: StartImpersonationInput,
  meta: RequestMeta,
  deps: { mint?: Minter; now?: () => Date } = {},
) {
  if (!caller.platformOwner) throw new Error("forbidden");

  const reason = normalizeImpersonationReason(input.reason);
  const ttlSeconds = resolveImpersonationTtlSeconds(input.ttlSeconds);
  const targetStaffId = typeof input.targetStaffId === "string" ? input.targetStaffId.trim() : "";
  if (!targetStaffId) throw new Error("target_required");

  const { data: targetRow, error: targetError } = await supabase
    .from("staff")
    .select("id, full_name, email, platform_owner, status, expires_at")
    .eq("id", targetStaffId)
    .single();
  if (targetError || !targetRow) throw new Error("not_found");

  const target: ImpersonationTarget = {
    id: targetRow.id as string,
    fullName: targetRow.full_name as string,
    email: targetRow.email as string,
    platformOwner: Boolean(targetRow.platform_owner),
    status: targetRow.status as string,
    expiresAt: (targetRow.expires_at as string | null) ?? null,
  };

  const now = deps.now?.() ?? new Date();
  assertMayStartImpersonation(caller, target, now.getTime());

  const nowIso = now.toISOString();
  const { error: closeError } = await supabase
    .from("platform_impersonation_log")
    .update({ ended_at: nowIso })
    .eq("actor_staff_id", caller.staffId)
    .is("ended_at", null);
  if (closeError) throw new Error("log_write_failed");

  const logRow = buildImpersonationLogRow({
    actorStaffId: caller.staffId,
    targetStaffId: target.id,
    reason,
    ttlSeconds,
    now,
    ip: meta.ip,
    userAgent: meta.userAgent,
  });

  const { data: inserted, error: insertError } = await supabase
    .from("platform_impersonation_log")
    .insert(logRow)
    .select("id")
    .single();
  if (insertError || !inserted?.id) throw new Error("log_write_failed");

  const impersonationId = inserted.id as string;
  const mint = deps.mint ?? mintStaffToken;
  try {
    const token = await mint(supabase, target.id, false, {
      ttlSeconds,
      actorType: "impersonation",
      readOnly: true,
      extraClaims: impersonationTokenClaims({
        actorStaffId: caller.staffId,
        impersonationId,
        expiresAt: logRow.expires_at,
      }),
    });
    return {
      token,
      impersonationId,
      expiresAt: logRow.expires_at,
      target: {
        staffId: target.id,
        fullName: target.fullName,
        email: target.email,
      },
    };
  } catch (err) {
    await supabase
      .from("platform_impersonation_log")
      .update({ ended_at: new Date().toISOString() })
      .eq("id", impersonationId);
    throw err;
  }
}
