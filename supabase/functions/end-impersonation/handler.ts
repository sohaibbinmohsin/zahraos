import { SupabaseClient } from "@supabase/supabase-js";
import type { ImpersonationCaller } from "../start-impersonation/handler.ts";

/**
 * Close the caller's view-as log row. Does not mint a token and does not
 * touch passwords. The client drops the impersonation JWT and asks
 * mint-staff-token for the owner's own staff token afterwards.
 */
export async function endImpersonation(
  supabase: SupabaseClient,
  caller: ImpersonationCaller,
  input: { impersonationId?: unknown },
  deps: { now?: () => Date } = {},
) {
  if (!caller.platformOwner) throw new Error("forbidden");
  const impersonationId = typeof input.impersonationId === "string" ? input.impersonationId.trim() : "";
  if (!impersonationId) throw new Error("impersonation_id_required");

  const { data, error } = await supabase
    .from("platform_impersonation_log")
    .select("id, actor_staff_id, ended_at")
    .eq("id", impersonationId)
    .single();
  if (error || !data) throw new Error("not_found");
  if (data.actor_staff_id !== caller.staffId) throw new Error("forbidden");

  if (data.ended_at) {
    return { ended: true, impersonationId, endedAt: data.ended_at as string };
  }

  const endedAt = (deps.now?.() ?? new Date()).toISOString();
  const { error: updateError } = await supabase
    .from("platform_impersonation_log")
    .update({ ended_at: endedAt })
    .eq("id", impersonationId);
  if (updateError) throw new Error("log_write_failed");
  return { ended: true, impersonationId, endedAt };
}
