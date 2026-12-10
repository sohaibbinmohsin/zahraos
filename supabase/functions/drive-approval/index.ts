import { getAdminClient } from "../_shared/supabaseAdmin.ts";
import { verifyPlatformStaffSession } from "../_shared/verifyPlatformStaffSession.ts";
import { rejectImpersonatedWrite } from "../_shared/impersonationGuard.ts";
import { corsHeaders, corsPreflightResponse } from "../_shared/cors.ts";
import { reviewDriveApproval } from "./handler.ts";

export async function handleRequest(req: Request): Promise<Response> {
  const preflight = corsPreflightResponse(req);
  if (preflight) return preflight;

  try {
    const supabase = getAdminClient();
    const session = await verifyPlatformStaffSession(
      supabase,
      req.headers.get("Authorization"),
    );
    await rejectImpersonatedWrite(supabase, session.staffId, req);
    const input = await req.json();
    const result = await reviewDriveApproval(supabase, session, input);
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
      : message === "not_found"
      ? 404
      : message === "not_pending_approval"
      ? 409
      : 400;
    return new Response(JSON.stringify({ error: message }), {
      status,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    });
  }
}

if (import.meta.main) Deno.serve(handleRequest);
