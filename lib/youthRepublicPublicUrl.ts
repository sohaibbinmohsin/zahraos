/** Public Youth Republic site. Overridden by NEXT_PUBLIC_YOUTH_REPUBLIC_URL. */
export const DEFAULT_YOUTH_REPUBLIC_URL = "https://youthrepublic.themohsinproject.org";

/**
 * Volunteer-facing page for one drive.
 * Youth Republic route: `frontend/app/opportunities/[id]` → `/opportunities/:id`.
 */
export function youthRepublicDriveUrl(opportunityId: string): string {
  const configured = process.env.NEXT_PUBLIC_YOUTH_REPUBLIC_URL?.trim() ?? "";
  const base = (configured || DEFAULT_YOUTH_REPUBLIC_URL).replace(/\/+$/, "");
  return `${base}/opportunities/${opportunityId}`;
}
