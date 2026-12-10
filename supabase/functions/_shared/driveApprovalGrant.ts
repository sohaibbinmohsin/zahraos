import { getNumericDate } from "https://deno.land/x/djwt@v3.0.2/mod.ts";
import { signStaffJwt } from "./staffJwt.ts";

export const DRIVE_APPROVAL_PURPOSE = "drive_approval";
const GRANT_TTL_SECONDS = 5 * 60;

export type DriveApprovalDecision = "approved" | "rejected";

export interface SignDriveApprovalGrantParams {
  opportunityId: string;
  organizationId: string;
  decision: DriveApprovalDecision;
  reviewerStaffId: string;
  rejectionReason?: string | null;
}

export async function signDriveApprovalGrant(
  params: SignDriveApprovalGrantParams,
): Promise<string> {
  const trimmedReason = typeof params.rejectionReason === "string"
    ? params.rejectionReason.trim()
    : "";
  return await signStaffJwt({
    purpose: DRIVE_APPROVAL_PURPOSE,
    opportunity_id: params.opportunityId,
    organization_id: params.organizationId,
    decision: params.decision,
    reviewer_staff_id: params.reviewerStaffId,
    ...(trimmedReason ? { rejection_reason: trimmedReason } : {}),
    exp: getNumericDate(GRANT_TTL_SECONDS),
  });
}
