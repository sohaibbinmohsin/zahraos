import { SupabaseClient } from "@supabase/supabase-js";
import { functionsUrlForModule } from "./moduleBackends.ts";
import { mintStaffToken } from "../mint-staff-token/handler.ts";

export interface ResolvedYouthRepublicVolunteer {
  volunteerId: string;
  volunteerCode: string;
}

export async function resolveYouthRepublicVolunteer(
  supabase: SupabaseClient,
  staffId: string,
  platformOwner: boolean,
  organizationId: string,
  volunteerCode: string,
): Promise<ResolvedYouthRepublicVolunteer> {
  const baseUrl = functionsUrlForModule("youth-republic");
  if (!baseUrl) throw new Error("youth_republic_unconfigured");
  const staffToken = await mintStaffToken(supabase, staffId, platformOwner);
  const response = await fetch(`${baseUrl.replace(/\/$/, "")}/lookup-youth-republic-member`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${staffToken}`,
    },
    body: JSON.stringify({ organizationId, youthRepublicId: volunteerCode.trim() }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(typeof body.error === "string" ? body.error : "volunteer_not_found");
  }
  const volunteerId = typeof body.volunteerId === "string" ? body.volunteerId : "";
  const code = typeof body.volunteerCode === "string" ? body.volunteerCode : volunteerCode.trim();
  if (!volunteerId) throw new Error("volunteer_not_found");
  return { volunteerId, volunteerCode: code };
}

export function volunteerLinkError(error: unknown): Error {
  const message = error instanceof Error ? error.message : "";
  if (message === "volunteer_not_found" || message === "volunteer_pending_verification") {
    return new Error("No verified volunteer was found for that Youth Republic id.");
  }
  if (typeof message === "string" && /staff_youth_republic_volunteer_id_active_key|youth_republic_volunteer_id/i.test(message)) {
    return new Error("That Youth Republic id is already linked to another team member.");
  }
  return error instanceof Error ? error : new Error("youth_republic_unavailable");
}
