# Drive Hierarchy & Approval Workflow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enforce the ZahraOS role hierarchy on Youth Republic drives so only `Platform Owner`, `Super Admin`, and `Org Admin` can publish or edit live drives directly, while all other drive-writing roles (`City Lead`, `Chapter Lead`, `Drive Coordinator`, custom roles) submit drives and live edits to `pending_approval` for a strictly higher-ranked, in-scope approver to approve or reject.

**Architecture:** Youth Republic stores `pending_approval` / `rejected` statuses and submission/review metadata on `opportunities` (keeping unapproved drives hidden from volunteers and public routes), while enforcing publish/edit gating server-side from the ZahraOS staff JWT (`can_publish_drives_directly` per `youth-republic` entry in `module_access`). ZahraOS hosts the `drive-approval` edge function, which resolves caller and submitter hierarchy from ZahraOS's org/role/chapter tables, verifies `approver rank > submitter rank` within scope, and issues a short-lived signed `driveApprovalGrant` JWT to Youth Republic's `update-opportunity`.

**Tech Stack:** TypeScript, Next.js (App Router), Vitest, Deno (Supabase Edge Functions), PostgreSQL / Supabase Migrations.

**Spec:** [2026-12-10-drive-hierarchy-approval-design.md](file:///home/antigravity/sohaibbinmohsin/.worktrees/zahraos-drive-hierarchy-approval/docs/superpowers/specs/2026-12-10-drive-hierarchy-approval-design.md)

## Global Constraints

- **Two-repo isolation:** Create separate dedicated git worktrees (`youth-republic` and `zahraos`) before editing either repo; never push directly to `main`.
- **UI component rule (ZahraOS):** Always use `@/components/ui/Select` instead of native `<select>` elements.
- **Per-org capability claim:** `can_publish_drives_directly` MUST live per organization on each `youth-republic` entry in `module_access` (never as a single top-level JWT claim) and MUST be `false` when `readOnly` (View-As).
- **No public leakage:** `draft`, `pending_approval`, and `rejected` drives MUST never appear on the Youth Republic noticeboard, public opportunity pages, OG routes, or volunteer-facing APIs.
- **No self-approval or peer-approval:** A staff member can never approve their own drive, and a `City Lead` cannot approve another `City Lead`'s drive; `Chapter Lead` and below cannot approve drives at all.

## Review Focus

1. **Online drive with `chapterId` reviewed by city-scoped `City Lead`:** `isOnline = true` sets `opportunity.city = null`; `drive-approval` must resolve city from `chapterCity.get(opportunity.chapterId)` so a city-scoped `City Lead` can approve online drives in their city's chapters, while org-wide online drives (`chapterId = null`) require `Org Admin`+ or org-wide `City Lead`. *(Pinned in Task 2 & Task 4 tests)*
2. **Missing or deactivated submitter on `pending_approval` drive:** Fail-closed — if `submittedByStaffId` (and `createdBy`) is `null` or references a deactivated/removed staff member, `City Lead` must be denied (`403`) and only `Org Admin`+ can approve/reject. *(Pinned in Task 2 & Task 4 tests)*
3. **Editing a `pending_approval` drive by a non-submitter non-admin (e.g., `City Lead` editing `Chapter Lead`'s pending drive):** `update-opportunity` must reject with `forbidden` (`403`); only the original submitter or a direct publisher (`canPublishDrivesDirectly`) may edit while `pending_approval`. *(Pinned in Task 3 tests)*
4. **Multi-org user (`Org Admin` in Org A, `Chapter Lead` in Org B):** Publishing directly in Org B must be coerced to `pending_approval` because `canPublishDrivesDirectly` is evaluated per-organization on `module_access`. *(Pinned in Task 2 & Task 3 tests)*
5. **View-As impersonation (`readOnly: true`) by an `Org Admin` or `Super Admin`:** `mint-staff-token` must force `can_publish_drives_directly: false` in `module_access` so impersonation can never bypass the approval gate. *(Pinned in Task 2 tests)*

---

## File Structure Map

### `youth-republic`
- `backend/supabase/migrations/0035_opportunities_approval_hierarchy.sql` (Create): Extend `opportunities_status_override_check`, add submission/review columns, update RLS to hide `pending_approval` and `rejected`.
- `backend/supabase/functions/_shared/verifyStaffToken.ts` (Modify): Parse `canPublishDrivesDirectly` on `ModuleAccessEntry`.
- `backend/supabase/functions/_shared/driveApprovalGrant.ts` (Create): Verify short-lived `drive_approval` grant JWTs signed by ZahraOS.
- `backend/supabase/functions/create-opportunity/handler.ts` (Modify): Coerce non-draft creation to `pending_approval` when `!canPublishDrivesDirectly`; record `submitted_by_staff_id` & `submitted_at`.
- `backend/supabase/functions/update-opportunity/handler.ts` (Modify): Enforce live-edit re-approval, `pending_approval` edit restriction, and `driveApprovalGrant` for `open` / `rejected` transitions.
- `backend/supabase/functions/list-opportunities/handler.ts` & `get-opportunity-detail/handler.ts` (Modify): Select and return `submittedByStaffId`, `submittedAt`, `reviewedByStaffId`, `reviewedAt`, `rejectionReason`.
- `frontend/lib/opportunityData.ts`, `frontend/lib/opportunityDataServer.ts`, `frontend/lib/publicOpportunity.ts` (Modify): Exclude `pending_approval` and `rejected` from public/volunteer queries and shareability checks.

### `zahraos`
- `lib/driveApproval.ts` (Create): Shared hierarchy rank & `canApproveDrive` / `canPublishDrivesDirectly` rules (reusing constants/patterns from `lib/hoursApproval.ts`).
- `supabase/functions/mint-staff-token/handler.ts` (Modify): Emit `can_publish_drives_directly` on each `youth-republic` `module_access` entry (`false` when `readOnly`).
- `supabase/functions/_shared/driveApprovalGrant.ts` (Create): Mint short-lived `drive_approval` grant JWTs.
- `supabase/functions/drive-approval/handler.ts` & `index.ts` (Create): Verify staff session & impersonation guard, fetch drive detail, check `canApproveDrive`, mint grant, and call Youth Republic `update-opportunity`.
- `components/shell/AppShell.tsx` & `components/shell/useStaffPermissions.ts` (Modify): Expose `canPublishDrivesDirectly` per selected org.
- `lib/youthRepublicFunctions.ts` (Modify): Add `driveApproval(...)` client call and submission/review fields on `OpportunitySummary` / `OpportunityDetail`.
- `components/youth-republic/CreateOpportunityForm.tsx` (Modify): Show **Submit for Approval** for non-direct roles, live-edit re-approval warning banner, and rejection-reason banner.
- `app/youth-republic/drives/page.tsx` (Modify): Add `Pending Approval` / `Rejected` status filters & badges, and **Approve & Publish** / **Reject** (with reason dialog) actions.

---

### Task 1: Youth Republic DB Migration & Public Visibility Guards

**Files:**
- Create: `youth-republic/backend/supabase/migrations/0035_opportunities_approval_hierarchy.sql`
- Modify: `youth-republic/frontend/lib/opportunityData.ts`
- Modify: `youth-republic/frontend/lib/opportunityDataServer.ts`
- Modify: `youth-republic/frontend/lib/publicOpportunity.ts`
- Test: `youth-republic/frontend/lib/publicOpportunity.test.ts`

**Interfaces:**
- Produces: `opportunities` columns (`submitted_by_staff_id`, `submitted_at`, `reviewed_by_staff_id`, `reviewed_at`, `rejection_reason`) and `status_override` values `'pending_approval'`, `'rejected'`.

- [ ] **Step 1: Write failing tests in `youth-republic/frontend/lib/publicOpportunity.test.ts`**
  Assert `isPubliclyShareableOpportunity` returns `false` for `status_override: "pending_approval"` and `status_override: "rejected"`.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npm test -- lib/publicOpportunity.test.ts` (in `youth-republic/frontend`)
  Expected: FAIL (returns `true` for `pending_approval` / `rejected`).

- [ ] **Step 3: Create migration `0035_opportunities_approval_hierarchy.sql`**
  - Drop and recreate `opportunities_status_override_check` allowing `('draft', 'pending_approval', 'rejected', 'coming_soon', 'open', 'closed', 'in_progress', 'completed')`.
  - Add `submitted_by_staff_id uuid`, `submitted_at timestamptz`, `reviewed_by_staff_id uuid`, `reviewed_at timestamptz`, `rejection_reason text`.
  - Update public/volunteer RLS policies on `opportunities` (matching `0027_chapter_scoped_rls.sql`) so `status_override is null or status_override not in ('draft', 'pending_approval', 'rejected')`.

- [ ] **Step 4: Update `opportunityData.ts`, `opportunityDataServer.ts`, and `publicOpportunity.ts`**
  Exclude `draft`, `pending_approval`, and `rejected` in public queries and `isPubliclyShareableOpportunity(...)`.

- [ ] **Step 5: Run frontend tests to verify pass**
  Run: `npm test -- lib/publicOpportunity.test.ts` (in `youth-republic/frontend`)
  Expected: PASS.

- [ ] **Step 6: Commit**
  `git commit -m "feat: add pending_approval and rejected states to opportunities"`

---

### Task 2: ZahraOS Drive Hierarchy Helper & `mint-staff-token` Claim

**Files:**
- Create: `zahraos/lib/driveApproval.ts`
- Test: `zahraos/tests/permissions/driveApproval.test.ts`
- Modify: `zahraos/supabase/functions/mint-staff-token/handler.ts`
- Test: `zahraos/supabase/functions/mint-staff-token/handler.test.ts`

**Interfaces:**
- Produces (`zahraos/lib/driveApproval.ts`):
  - `DriveApprovalPerson` (extends `ApprovalPerson` pattern with `staffId: string`)
  - `DriveLocation { chapterId: string | null; city: string | null }`
  - `canPublishDrivesDirectly(person: Omit<DriveApprovalPerson, "staffId">): boolean`
  - `canApproveDrive(caller: DriveApprovalPerson, submitter: DriveApprovalPerson | null, drive: DriveLocation): boolean`
- Produces (`mint-staff-token`): `module_access[].can_publish_drives_directly: boolean` on `youth-republic` entries.

- [ ] **Step 1: Write failing unit tests in `zahraos/tests/permissions/driveApproval.test.ts` & `mint-staff-token/handler.test.ts`**
  Cover:
  - `canPublishDrivesDirectly`: `true` for `Platform Owner`, `Super Admin`, `Org Admin` (with `youth-republic` access); `false` for `City Lead`, `Chapter Lead`, `Drive Coordinator`, custom roles.
  - `canApproveDrive`:
    - `City Lead` approves `Chapter Lead` / `Drive Coordinator` in their city, including online drives with `chapterId` resolved via `chapters.city` *(Review Focus #1)*.
    - `City Lead` denied for another `City Lead`'s drive, their own drive, or an org-wide online drive (`chapterId = null`, `city = null`).
    - `City Lead` denied when submitter is `null` or deactivated *(Review Focus #2)*.
    - `Org Admin` / `Super Admin` / `Platform Owner` approves `City Lead` or lower (and missing/deactivated submitter), never self.
    - `Chapter Lead` / `Drive Coordinator` can never approve any drive.
  - `mint-staff-token`:
    - Multi-org user (`Org Admin` in Org A, `Chapter Lead` in Org B) gets `can_publish_drives_directly: true` in Org A's `module_access` and `false` in Org B's *(Review Focus #4)*.
    - `readOnly: true` (View-As) forces `can_publish_drives_directly: false` even for `Super Admin` / `Org Admin` *(Review Focus #5)*.

- [ ] **Step 2: Run tests to verify failure**
  Run: `npx vitest run tests/permissions/driveApproval.test.ts` and `deno test supabase/functions/mint-staff-token/handler.test.ts` (in `zahraos`).
  Expected: FAIL.

- [ ] **Step 3: Implement `zahraos/lib/driveApproval.ts` and update `mint-staff-token/handler.ts`**
  Reuse `highestChainRole`, `normalizeCity`, `normalizeEmail`, `approvalPersonFromRecords` patterns from `lib/hoursApproval.ts`.

- [ ] **Step 4: Run tests to verify pass**
  Run: `npx vitest run tests/permissions/driveApproval.test.ts` and `deno test supabase/functions/mint-staff-token/handler.test.ts`.
  Expected: PASS.

- [ ] **Step 5: Commit**
  `git commit -m "feat: add drive approval hierarchy rules and per-org token claim"`

---

### Task 3: Youth Republic Edge Functions & Signed Grant Verification

**Files:**
- Modify: `youth-republic/backend/supabase/functions/_shared/verifyStaffToken.ts`
- Create: `youth-republic/backend/supabase/functions/_shared/driveApprovalGrant.ts`
- Modify: `youth-republic/backend/supabase/functions/create-opportunity/handler.ts`
- Modify: `youth-republic/backend/supabase/functions/update-opportunity/handler.ts`
- Modify: `youth-republic/backend/supabase/functions/list-opportunities/handler.ts`
- Modify: `youth-republic/backend/supabase/functions/get-opportunity-detail/handler.ts`
- Test: `youth-republic/backend/supabase/functions/create-opportunity/handler.test.ts`
- Test: `youth-republic/backend/supabase/functions/update-opportunity/handler.test.ts`

**Interfaces:**
- Consumes: `module_access[].can_publish_drives_directly` from ZahraOS JWT; `x-drive-approval-grant` header (signed JWT with `{ purpose: "drive_approval", opportunity_id, organization_id, decision, reviewer_staff_id, rejection_reason? }`).
- Produces: `staffCanPublishDrivesDirectly(claims, organizationId): boolean`; `verifyDriveApprovalGrant(token, opportunityId, organizationId)`.

- [ ] **Step 1: Write failing tests in `create-opportunity/handler.test.ts` and `update-opportunity/handler.test.ts`**
  Cover:
  - Non-direct role (`canPublishDrivesDirectly: false`) creating a non-draft drive (or submitting a draft) → coerced to `status_override = 'pending_approval'`, `submitted_by_staff_id = claims.staffId`, `submitted_at` set, `rejection_reason = null`.
  - Multi-org user (`canPublishDrivesDirectly: true` in Org A, `false` in Org B) creating in Org B → coerced to `pending_approval` *(Review Focus #4)*.
  - Non-direct role editing an already-live drive → transitions to `status_override = 'pending_approval'`, updates `submitted_by_staff_id` / `submitted_at`.
  - Non-submitter non-direct role (e.g., `City Lead`) trying to edit a `pending_approval` drive → throws `forbidden` *(Review Focus #3)*.
  - Valid `driveApprovalGrant` on `update-opportunity` → allows setting `statusOverride: "open"` or `"rejected"` (+ `rejectionReason`), sets `reviewed_by_staff_id` & `reviewed_at`.
  - Direct publisher (`canPublishDrivesDirectly: true`) → publishes and edits live drives directly without grant.

- [ ] **Step 2: Run Deno tests to verify failure**
  Run: `deno test supabase/functions/create-opportunity/handler.test.ts supabase/functions/update-opportunity/handler.test.ts` (in `youth-republic/backend`).
  Expected: FAIL.

- [ ] **Step 3: Implement `verifyStaffToken.ts`, `driveApprovalGrant.ts`, and handler updates**
  Update `create-opportunity`, `update-opportunity`, `list-opportunities`, and `get-opportunity-detail` handlers.

- [ ] **Step 4: Run Deno tests to verify pass**
  Run: `deno test supabase/functions/` (in `youth-republic/backend`).
  Expected: PASS.

- [ ] **Step 5: Commit**
  `git commit -m "feat: enforce drive approval gate and grant verification in opportunity functions"`

---

### Task 4: ZahraOS `drive-approval` Edge Function & Signed Grant

**Files:**
- Create: `zahraos/supabase/functions/_shared/driveApprovalGrant.ts`
- Create: `zahraos/supabase/functions/drive-approval/handler.ts`
- Create: `zahraos/supabase/functions/drive-approval/index.ts`
- Test: `zahraos/supabase/functions/drive-approval/handler.test.ts`

**Interfaces:**
- Consumes: `canApproveDrive` (`zahraos/lib/driveApproval.ts`), `get-opportunity-detail` and `update-opportunity` on Youth Republic.
- Produces: `POST /functions/v1/drive-approval` accepting `{ organizationId, opportunityId, decision: "approved" | "rejected", rejectionReason?: string }`.

- [ ] **Step 1: Write failing tests in `zahraos/supabase/functions/drive-approval/handler.test.ts`**
  Cover:
  - `City Lead` approves `Chapter Lead`'s `pending_approval` drive (including online drive with `chapterId` in their city *(Review Focus #1)*).
  - `City Lead` rejects `Chapter Lead`'s drive with `rejectionReason`.
  - `City Lead` denied (`403`) on another `City Lead`'s drive, own drive, wrong city, or missing/deactivated submitter *(Review Focus #2)*.
  - `Org Admin` approves `City Lead`'s drive and orphaned/deactivated-submitter drives.
  - `Chapter Lead` denied (`403`).
  - Rejects when drive is not `pending_approval` (`409` / `400`).

- [ ] **Step 2: Run Deno test to verify failure**
  Run: `deno test supabase/functions/drive-approval/handler.test.ts` (in `zahraos`).
  Expected: FAIL.

- [ ] **Step 3: Implement `_shared/driveApprovalGrant.ts` and `drive-approval/handler.ts` + `index.ts`**
  Mirror `hours-approval/handler.ts`: verify staff session + `rejectImpersonatedWrite`, fetch opportunity from Youth Republic, resolve caller & submitter records from ZahraOS DB (including `chapters.city`), validate `canApproveDrive`, mint `driveApprovalGrant`, and call Youth Republic `update-opportunity` with `x-drive-approval-grant`.

- [ ] **Step 4: Run Deno test to verify pass**
  Run: `deno test supabase/functions/drive-approval/handler.test.ts` (in `zahraos`).
  Expected: PASS.

- [ ] **Step 5: Commit**
  `git commit -m "feat: add drive-approval edge function and signed grant"`

---

### Task 5: ZahraOS Permissions, API Client, & Drives UI

**Files:**
- Modify: `zahraos/components/shell/AppShell.tsx`
- Modify: `zahraos/components/shell/useStaffPermissions.ts`
- Modify: `zahraos/lib/youthRepublicFunctions.ts`
- Modify: `zahraos/components/youth-republic/CreateOpportunityForm.tsx`
- Modify: `zahraos/app/youth-republic/drives/page.tsx`
- Test: `zahraos/app/youth-republic/drives/page.test.tsx`
- Test: `zahraos/components/youth-republic/CreateOpportunityForm.test.tsx` (or existing form test)

**Interfaces:**
- Consumes: `driveApproval` (`lib/youthRepublicFunctions.ts`), `canPublishDrivesDirectly` (`useStaffPermissions`).

- [ ] **Step 1: Write failing UI tests in `zahraos/app/youth-republic/drives/page.test.tsx`**
  Cover:
  - Non-direct role sees **Submit for Approval** (not **Publish**) in `CreateOpportunityForm`, and sees a live-edit re-approval warning banner when editing a live drive.
  - `Pending Approval` and `Rejected` statuses render in `STATUS_OPTIONS` (`@/components/ui/Select`) and on drive cards (with `rejectionReason` displayed).
  - Eligible approver sees **Approve & Publish** and **Reject** buttons on `pending_approval` cards (calling `driveApproval`), while submitter / `Chapter Lead` does not.

- [ ] **Step 2: Run Vitest to verify failure**
  Run: `npx vitest run app/youth-republic/drives/page.test.tsx` (in `zahraos`).
  Expected: FAIL.

- [ ] **Step 3: Implement permissions, API client, `CreateOpportunityForm`, and `drives/page.tsx` updates**
  - Parse `canPublishDrivesDirectly` in `AppShell.tsx` & expose in `useStaffPermissions.ts`.
  - Add `driveApproval` and new opportunity fields in `lib/youthRepublicFunctions.ts`.
  - Update `CreateOpportunityForm.tsx` button label, live-edit warning banner, and rejection-reason banner.
  - Update `app/youth-republic/drives/page.tsx` status filters, badges, **Approve & Publish**, and **Reject** reason dialog.

- [ ] **Step 4: Run Vitest & typecheck**
  Run: `npx vitest run app/youth-republic/drives/page.test.tsx` and `npx tsc --noEmit` (in `zahraos`).
  Expected: PASS.

- [ ] **Step 5: Commit**
  `git commit -m "feat: add drive approval workflow UI and permissions"`
