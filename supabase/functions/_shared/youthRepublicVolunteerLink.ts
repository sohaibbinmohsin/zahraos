import { SupabaseClient } from "@supabase/supabase-js";
import { functionsUrlForModule } from "./moduleBackends.ts";
import { mintStaffToken } from "../mint-staff-token/handler.ts";
import {
  indexYouthRepublicOrgVolunteers,
  lookupYouthRepublicVolunteer,
  type IndexedYouthRepublicVolunteers,
  type ResolvedYouthRepublicVolunteer,
} from "./youthRepublicVolunteer.ts";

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

export async function indexYouthRepublicOrgVolunteersForStaff(
  supabase: SupabaseClient,
  staffId: string,
  platformOwner: boolean,
  organizationId: string,
  chapterId: string,
  volunteerCodes: string[],
): Promise<IndexedYouthRepublicVolunteers> {
  const baseUrl = functionsUrlForModule("youth-republic");
  if (!baseUrl || volunteerCodes.length === 0) {
    return { indexedVolunteerIds: [], skippedCodes: [] };
  }
  const staffToken = await mintStaffToken(supabase, staffId, platformOwner);
  return indexYouthRepublicOrgVolunteers(
    baseUrl,
    staffToken,
    organizationId,
    chapterId,
    volunteerCodes,
  );
}
