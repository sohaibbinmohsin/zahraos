# Drive Hierarchy & Approval Workflow Design

**Date:** 2026-12-10  
**Repos:** `zahraos`, `youth-republic`  
**Status:** Draft (pending builder check & user approval)

---

## 1. Intent & Why

Currently in ZahraOS, every role with `opportunities:write` / `opportunities:update` (`Super Admin`, `Org Admin`, `City Lead`, `Chapter Lead`, `Drive Coordinator`, and custom roles with drive permissions) can publish drives directly to the public Youth Republic noticeboard, scoped only by chapter. This allows unvetted or incorrect drives to go live immediately.

We want the same organizational hierarchy used elsewhere in ZahraOS (such as hours verification) to gate drive publication and edits to live drives, so only verified drives reach volunteers.

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- **Direct publish for top-level admins:** `Platform Owner`, `Super Admin`, and `Org Admin` (with `youth-republic` module access) can create, publish, and edit live drives without approval.
- **Approval gate for all other roles:** `City Lead`, `Chapter Lead`, `Drive Coordinator`, and any custom role with drive write access must submit new drives—and edits to already-live drives—for approval (`pending_approval`) before they appear on Youth Republic.
- **Hierarchy-enforced approval:**
  - Drives submitted by `Chapter Lead`, `Drive Coordinator`, or custom roles can be approved/rejected by a `City Lead` (for that drive's city/chapter scope) or by `Org Admin` / `Super Admin` / `Platform Owner`.
  - Drives submitted by a `City Lead` can be approved/rejected by `Org Admin` / `Super Admin` / `Platform Owner`.
- **Actionable rejection:** Approvers can reject a pending drive with an optional reason so the creator can edit and resubmit.

### Non-Goals
- Staged `pending_revision` payloads that keep an older version of a drive live while edits await re-approval (deferred; editing a live drive pulls it into `pending_approval` until re-approved).
- Changes to volunteer application forms, shift hours logging, or volunteer verification flows.

### Anti-Goals
- **No self-approval or peer-approval:** A staff member can never approve their own drive, and a `City Lead` cannot approve another `City Lead`'s drive. `Chapter Lead` and below cannot approve drives at all.
- **No public leakage:** `draft`, `pending_approval`, and `rejected` drives must never appear on the Youth Republic noticeboard, public opportunity detail pages, OG share image routes, or volunteer-facing APIs.

## 3. Constraints

- **Two-project split:** Org hierarchy (`staff_org_roles`, `staff_role_assignments`, `roles`, `chapters`) lives in **ZahraOS** Supabase; the `opportunities` table and public noticeboard live in **Youth Republic** Supabase. Youth Republic's edge functions only receive the signed ZahraOS staff JWT (plus any short-lived signed approval grant), so hierarchy comparisons must happen in ZahraOS and be enforced server-side in Youth Republic.
- **Existing UI conventions:** ZahraOS UI must use `@/components/ui/Select` (never native `<select>`).

## 4. Approaches Considered

1. **Mirror `hours-approval` with `pending_approval` status & signed approval grant (Selected):**
   Add `pending_approval` and `rejected` statuses to `opportunities`, enforce direct-publish vs. submit-for-approval in Youth Republic using a ZahraOS JWT capability/rank claim, and run `approver rank > submitter rank` checks in a ZahraOS `drive-approval` edge function that issues a signed grant to Youth Republic.
   - *Trade-off:* Editing a live drive temporarily hides it (`pending_approval`) until re-approved, but the data model stays simple, no unapproved content can remain live, and it reuses the proven `hours-approval` architecture.
2. **Staged `pending_revision` JSONB for live edits (Deferred):**
   Keep the old approved version live while edits sit in a separate revision column.
   - *Trade-off:* Avoids hiding active drives during edits, but adds substantial complexity around diffing/previewing two versions of fields, dates, cover images, and application forms.
3. **Static JWT permission split (`opportunities:publish` vs `opportunities:submit`) (Rejected):**
   Static permissions cannot express dynamic rank comparison (e.g., allowing a `City Lead` to publish a `Chapter Lead`'s drive while blocking them from publishing their own or another `City Lead`'s drive).

## 5. Design Details

### 5.1 Hierarchy Chain & Rules

Reuse the chain model from `zahraos/lib/hoursApproval.ts` in a shared or parallel helper (`zahraos/lib/driveApproval.ts`):

| Rank | Role | Can publish/edit live directly? | Can approve drives? |
| :--- | :--- | :--- | :--- |
| 5 | `Platform Owner` (`staff.platform_owner`) | Yes | Yes (rank < 5) |
| 4 | `Super Admin` (`org_tier = super_admin` or role `Super Admin`) | Yes | Yes (rank < 4) |
| 3 | `Org Admin` (`org_tier = admin` or role `Org Admin`, with `youth-republic` access) | Yes | Yes (rank < 3) |
| 2 | `City Lead` (scoped to assigned chapters' cities; `org_wide` = all cities) | No | Yes (rank < 2 within city scope) |
| 1 | `Chapter Lead` | No | No |
| 0 | `Drive Coordinator` / custom roles | No | No |

- **Approval eligibility (`canApproveDrive`):**
  1. Caller is active and `caller.staffId !== submitter.staffId` (plus normalized email inequality check).
  2. `callerRank >= 2` (`City Lead` or higher) and `callerRank > submitterRank`.
  3. If `callerRank === 2` (`City Lead`): caller's `cityLeadCities` is `null` (org-wide) OR contains the drive's resolved city (normalized case-insensitive match). *Builder/architectural call:* resolve city as `opportunity.city ?? chapterCity.get(opportunity.chapterId)` (matching `hoursApproval.ts`), so city-scoped `City Lead`s can approve online drives belonging to a chapter in their city, while org-wide online drives (`chapterId = null`, `city = null`) require `Org Admin`+ or an org-wide `City Lead`.
  4. If `caller` is chapter-scoped `Org Admin` (assigned `Org Admin` with `scope_kind = 'chapter'`): scoped to their assigned chapter(s) via existing `chapter_scopes` enforcement (blocked on other chapters and `chapter_id = null` org-wide drives).
  5. *Builder/architectural call (fail-closed):* If `submittedByStaffId` (falling back to `createdBy`) is `null` or references a deactivated/removed staff member, treat the submitter as requiring `Org Admin`+ (rank >= 3) to approve or reject.

### 5.2 Youth Republic Database & Visibility (`youth-republic/backend` & `frontend`)

1. **Migration on `opportunities`:**
   - Update `opportunities_status_override_check` to allow:
     `('draft', 'pending_approval', 'rejected', 'coming_soon', 'open', 'closed', 'in_progress', 'completed')`.
   - Add columns:
     - `submitted_by_staff_id uuid`
     - `submitted_at timestamptz`
     - `reviewed_by_staff_id uuid`
     - `reviewed_at timestamptz`
     - `rejection_reason text`
2. **Public visibility & RLS:**
   - Update RLS policies (following `0027_chapter_scoped_rls.sql`) and `youth-republic/frontend` data loaders (`opportunityData.ts`, `opportunityDataServer.ts`, `publicOpportunity.ts`, `opportunityStatus.ts`) so `draft`, `pending_approval`, and `rejected` are treated as non-public and never returned to volunteers or public routes.

### 5.3 ZahraOS Staff Token & Youth Republic Edge Functions

1. **`mint-staff-token` (`zahraos`):**
   - *Builder/architectural call:* Add `can_publish_drives_directly: boolean` **per organization** on each `youth-republic` entry inside `module_access` (not as a single top-level claim), since a user can hold `Org Admin` in Org A and `Chapter Lead` in Org B. It is `true` when the user is `Platform Owner`, `Super Admin`, or `Org Admin` (including chapter-scoped `Org Admin`, whose `chapter_scopes` still pin which chapters they can touch) for that org, and always `false` when `readOnly` / View-As.
2. **`create-opportunity` & `update-opportunity` (`youth-republic`):**
   - Return `submittedByStaffId`, `submittedAt`, `reviewedByStaffId`, `reviewedAt`, `rejectionReason` in `list-opportunities` and `get-opportunity-detail`.
   - **Direct publish vs. submit-for-approval:**
     - If `statusOverride === 'draft'`, allow saving as draft for any drive writer.
     - If caller does **not** have `can_publish_drives_directly` for that org (and does not present a valid signed `driveApprovalGrant` from ZahraOS):
       - Creating a non-draft drive or submitting a draft sets `status_override = 'pending_approval'`, `submitted_by_staff_id = staffClaims.staff_id`, `submitted_at = now()`, `rejection_reason = null`.
       - Editing an already-live drive (`status_override` is `null`, `'open'`, `'coming_soon'`, `'in_progress'`, `'closed'`) also transitions it to `status_override = 'pending_approval'`, sets `submitted_by_staff_id` / `submitted_at`, and clears `rejection_reason`.
       - **Editing a `pending_approval` drive:** Only the original submitter (`submitted_by_staff_id === staffClaims.staff_id`) or a direct publisher (`can_publish_drives_directly === true`) may edit a drive while it is `pending_approval`. Other roles (including a `City Lead` reviewing a `Chapter Lead`'s drive) are blocked from editing it directly and should **Reject** with a reason so the creator can fix and resubmit.
     - If caller **has** `can_publish_drives_directly` OR presents a valid `driveApprovalGrant`:
       - Can transition to `'open'` (publish/approve) or `'rejected'` (with `rejectionReason`), recording `reviewed_by_staff_id` and `reviewed_at`.
   - **Archive / Delete:** Keep existing `opportunities:delete` permission checks.

### 5.4 ZahraOS `drive-approval` Edge Function & Signed Grant

- Add `_shared/driveApprovalGrant.ts` (signed short-lived JWT with `opportunity_id`, `organization_id`, `decision`, `reviewer_staff_id`, `rejection_reason`).
- Add `supabase/functions/drive-approval/handler.ts`:
  - Verifies staff session & `rejectImpersonatedWrite`.
  - Fetches drive details from Youth Republic (`get-opportunity-detail`) to read `submittedByStaffId` (fallback `createdBy`), `chapterId`, `city`, and current status (`pending_approval`).
  - Resolves caller and submitter hierarchy from ZahraOS DB (`staff`, `staff_org_roles`, `staff_role_assignments`, `roles`, `chapters`) and validates `canApproveDrive(...)`.
  - Mints `driveApprovalGrant` and calls Youth Republic `update-opportunity` to set `statusOverride: "open"` (on approve) or `statusOverride: "rejected"` + `rejectionReason` (on reject).

### 5.5 ZahraOS Drives UI (`app/youth-republic/drives/page.tsx` & `CreateOpportunityForm.tsx`)

- **Drives list & filters:**
  - Add `Pending Approval` (`pending_approval`) and `Rejected` (`rejected`) to `STATUS_OPTIONS`.
  - Render `Pending Approval` (`badge-pend`) and `Rejected` (`badge-neg`, showing `rejectionReason` on the card) status pills.
  - Show **Approve & Publish** and **Reject** actions on `pending_approval` cards for eligible approvers (and hide/disable for self-submitted drives or peers). Reject prompts for an optional reason.
- **Create / Edit form (`CreateOpportunityForm.tsx`):**
  - If `can_publish_drives_directly` is true: keep **Publish** / **Save Changes** + **Save Draft**.
  - If `can_publish_drives_directly` is false:
    - Primary button reads **Submit for Approval** (instead of **Publish**).
    - When editing an already-live drive, display a clear notice banner that saving changes will move the drive to **Pending Approval** and hide it from volunteers until re-approved.
    - When editing a rejected drive, display the `rejectionReason` banner at the top of the form.

## 6. Left to the Builder

- Exact Supabase migration sequence numbers in `zahraos` and `youth-republic`.
- Exact toast/confirmation copy and reject-reason dialog component structure.
- Unit and integration test fixtures covering all role pairs (`Platform Owner`, `Super Admin`, `Org Admin`, `City Lead`, `Chapter Lead`, `Drive Coordinator`, custom roles) and live-edit re-approval transitions.
