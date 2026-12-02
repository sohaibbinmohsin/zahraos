import { getNumericDate } from "https://deno.land/x/djwt@v3.0.2/mod.ts";
import { signStaffJwt } from "./staffJwt.ts";

export const HOURS_APPROVAL_PURPOSE = "hours_approval";
const GRANT_TTL_SECONDS = 5 * 60;

export async function signHoursApprovalGrant(activityHoursId: string, staffId: string): Promise<string> {
  return await signStaffJwt({
    purpose: HOURS_APPROVAL_PURPOSE,
    activity_hours_id: activityHoursId,
    staff_id: staffId,
    exp: getNumericDate(GRANT_TTL_SECONDS),
  });
}
