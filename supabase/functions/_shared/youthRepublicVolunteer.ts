import { SupabaseClient } from "@supabase/supabase-js";

export interface ResolvedYouthRepublicVolunteer {
  volunteerId: string;
  volunteerCode: string;
}

export async function lookupYouthRepublicVolunteer(
  baseUrl: string,
  staffToken: string,
  organizationId: string,
  volunteerCode: string,
): Promise<ResolvedYouthRepublicVolunteer> {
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

export async function resolveYouthRepublicVolunteer(
  supabase: SupabaseClient,
  staffId: string,
  platformOwner: boolean,
  organizationId: string,
  volunteerCode: string,
): Promise<ResolvedYouthRepublicVolunteer> {
  // Loaded by a variable so the Next.js typecheck, which imports these
  // handlers from tests, does not pull the Deno JWT signer into the app build.
  const specifier = "./youthRepublicVolunteerLink.ts";
  const link = await import(specifier) as {
    resolveYouthRepublicVolunteerForStaff: typeof resolveYouthRepublicVolunteer;
  };
  return link.resolveYouthRepublicVolunteerForStaff(
    supabase,
    staffId,
    platformOwner,
    organizationId,
    volunteerCode,
  );
}

export interface IndexedYouthRepublicVolunteers {
  indexedVolunteerIds: string[];
  skippedCodes: string[];
}

export async function indexYouthRepublicOrgVolunteers(
  baseUrl: string,
  staffToken: string,
  organizationId: string,
  chapterId: string | null,
  volunteerCodes: string[],
): Promise<IndexedYouthRepublicVolunteers> {
  const normalizedCodes = [...new Set(volunteerCodes.map((c) => c.trim().toUpperCase()).filter(Boolean))];
  if (normalizedCodes.length === 0) {
    return { indexedVolunteerIds: [], skippedCodes: [] };
  }

  const response = await fetch(`${baseUrl.replace(/\/$/, "")}/index-org-volunteers`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${staffToken}`,
    },
    body: JSON.stringify({
      organizationId,
      chapterId,
      volunteerCodes: normalizedCodes,
    }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(typeof body.error === "string" ? body.error : "youth_republic_unavailable");
  }
  return {
    indexedVolunteerIds: Array.isArray(body.indexedVolunteerIds) ? body.indexedVolunteerIds.map(String) : [],
    skippedCodes: Array.isArray(body.skippedCodes) ? body.skippedCodes.map(String) : [],
  };
}

export async function syncChapterRosterVolunteers(
  supabase: SupabaseClient,
  staffId: string,
  platformOwner: boolean,
  organizationId: string,
  chapterId: string,
  volunteerCodes: string[],
): Promise<IndexedYouthRepublicVolunteers> {
  if (volunteerCodes.length === 0) {
    return { indexedVolunteerIds: [], skippedCodes: [] };
  }
  // Skip dynamic Deno runtime import when running handler unit tests under Node/Vitest.
  if (typeof (globalThis as { Deno?: unknown }).Deno === "undefined") {
    return { indexedVolunteerIds: [], skippedCodes: [] };
  }
  const specifier = "./youthRepublicVolunteerLink.ts";
  const link = await import(specifier) as {
    indexYouthRepublicOrgVolunteersForStaff: typeof syncChapterRosterVolunteers;
  };
  return link.indexYouthRepublicOrgVolunteersForStaff(
    supabase,
    staffId,
    platformOwner,
    organizationId,
    chapterId,
    volunteerCodes,
  );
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
