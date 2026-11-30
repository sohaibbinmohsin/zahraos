import { SupabaseClient } from "@supabase/supabase-js";
import { IMPERSONATION_HEADER, tokenClaimsBlockWrites } from "../../../lib/impersonationPolicy.ts";
import { verifyStaffJwt } from "./staffJwt.ts";

export function edgeErrorStatus(message: string): number {
  if (message === "unauthorized") return 401;
  if (message === "forbidden" || message === "writes_blocked") return 403;
  if (message === "not_found") return 404;
  return 400;
}

async function presentedTokenBlocksWrites(req: Request): Promise<boolean> {
  const candidates: string[] = [];
  const header = req.headers.get(IMPERSONATION_HEADER) ?? req.headers.get("X-Zahra-Impersonation");
  if (header) candidates.push(header.trim());
  const auth = req.headers.get("Authorization");
  if (auth?.startsWith("Bearer ")) candidates.push(auth.slice("Bearer ".length).trim());

  for (const token of candidates) {
    if (!token) continue;
    try {
      const payload = await verifyStaffJwt(token);
      if (tokenClaimsBlockWrites(payload)) return true;
    } catch {
      // The caller's Supabase access token is not a staff JWT. A verify
      // failure is not a write block; the log lookup below still runs.
    }
  }
  return false;
}

/**
 * Refuse a mutation while a view-as session is in force.
 *
 * Two independent checks, both server-side:
 * 1. A staff JWT presented as Authorization or X-Zahra-Impersonation carries
 *    writes_blocked / impersonating / actor_type=impersonation.
 * 2. The caller's own staff id has an open, unexpired platform_impersonation_log
 *    row. Omitting the header does not skip this. The lookup fails closed.
 */
export async function rejectImpersonatedWrite(
  supabase: SupabaseClient,
  staffId: string,
  req: Request,
): Promise<void> {
  if (await presentedTokenBlocksWrites(req)) {
    throw new Error("writes_blocked");
  }

  const { data, error } = await supabase
    .from("platform_impersonation_log")
    .select("id")
    .eq("actor_staff_id", staffId)
    .is("ended_at", null)
    .gt("expires_at", new Date().toISOString())
    .limit(1);

  if (error) {
    console.error("impersonation write check failed", error);
    throw new Error("writes_blocked");
  }
  if ((data ?? []).length > 0) throw new Error("writes_blocked");
}
