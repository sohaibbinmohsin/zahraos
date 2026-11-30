import { getAdminClient } from "../_shared/supabaseAdmin.ts";
import { verifyPlatformStaffSession } from "../_shared/verifyPlatformStaffSession.ts";

import { rejectImpersonatedWrite } from "../_shared/impersonationGuard.ts";
import { corsHeaders, corsPreflightResponse } from "../_shared/cors.ts";
import { updateChapter } from "./handler.ts";

export async function handleRequest(req: Request): Promise<Response> {
  const preflight = corsPreflightResponse(req);
  if (preflight) return preflight;

  try {
    const supabase = getAdminClient();
    const { staffId, platformOwner } = await verifyPlatformStaffSession(
      supabase,
      req.headers.get("Authorization"),
    );
    await rejectImpersonatedWrite(supabase, staffId, req);
    const input = await req.json();
    const result = await updateChapter(supabase, staffId, platformOwner, input);
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown_error";
    const status =
      message === "unauthorized"
        ? 401
        : message === "forbidden" || message === "writes_blocked"
        ? 403
        : message === "not_found"
        ? 404
        : 400;
    return new Response(JSON.stringify({ error: message }), { status, headers: corsHeaders });
  }
}

if (import.meta.main) Deno.serve(handleRequest);
