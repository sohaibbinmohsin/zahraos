import { getAdminClient } from "../_shared/supabaseAdmin.ts";
import { verifyPlatformStaffSession } from "../_shared/verifyPlatformStaffSession.ts";
import { rejectImpersonatedWrite } from "../_shared/impersonationGuard.ts";
import { corsHeaders, corsPreflightResponse } from "../_shared/cors.ts";
import { reviewerForDecision, reviewHoursApproval } from "./handler.ts";

export async function handleRequest(req: Request): Promise<Response> {
  const preflight = corsPreflightResponse(req);
  if (preflight) return preflight;

  try {
    const supabase = getAdminClient();
    const session = await verifyPlatformStaffSession(supabase, req.headers.get("Authorization"));
    const input = await req.json();
    const mode = input?.mode === "commit" ? "commit" : "decide";
    if (mode === "commit") {
      await rejectImpersonatedWrite(supabase, session.staffId, req);
    }
    const reviewer = mode === "commit" ? session : await reviewerForDecision(req, session);
    const result = await reviewHoursApproval(supabase, reviewer, { ...input, mode });
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown_error";
    const status = message === "unauthorized"
      ? 401
      : message === "forbidden" || message === "writes_blocked"
      ? 403
      : 400;
    return new Response(JSON.stringify({ error: message }), {
      status,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    });
  }
}

if (import.meta.main) Deno.serve(handleRequest);
