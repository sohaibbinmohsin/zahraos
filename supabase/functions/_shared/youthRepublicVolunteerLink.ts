import { SupabaseClient } from "@supabase/supabase-js";
import { functionsUrlForModule } from "./moduleBackends.ts";
import { mintStaffToken } from "../mint-staff-token/handler.ts";
import { lookupYouthRepublicVolunteer, type ResolvedYouthRepublicVolunteer } from "./youthRepublicVolunteer.ts";

export async function resolveYouthRepublicVolunteerForStaff(
  supabase: SupabaseClient,
  staffId: string,
  platformOwner: boolean,
  organizationId: string,
  volunteerCode: string,
): Promise<ResolvedYouthRepublicVolunteer> {
  const baseUrl = functionsUrlForModule("youth-republic");
  if (!baseUrl) throw new Error("youth_republic_unconfigured");
  const staffToken = await mintStaffToken(supabase, staffId, platformOwner);
  return lookupYouthRepublicVolunteer(baseUrl, staffToken, organizationId, volunteerCode);
}
