# Applications & Hours Verification Pagination Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add `Previous` / `Next` pagination controls (`Showing X–Y of Z`, `PAGE_SIZE = 25`) to both `/youth-republic/applications` and `/youth-republic/hours` in ZahraOS, backed by server-side status, drive, and search filtering in `youth-republic`.

**Architecture:** The `list-applications` and `list-activity-hours` Supabase Edge Functions already paginate with `limit` (default 25) and `offset` and return `total`, but currently lack server-side search and (for hours) verification-status/opportunity filters, and `list-applications` treats `status` as an exact match instead of matching legacy pending values. We add those server-side filters in `youth-republic`, then wire `PAGE_SIZE = 25`, `offset`, debounced `search`, `status`/`verificationStatus`, and `opportunityId` into SWR keys and render the standard `Previous` / `Next` pagination footer in both ZahraOS pages.

**Tech Stack:** TypeScript, Deno (`deno test`, `@supabase/supabase-js`) in `youth-republic`; Next.js, React, SWR, Vitest + React Testing Library in `zahraos`.

**Spec:** Approved short design in conversation (`2026-12-09`): server-side filtering + `limit: 25` pagination across `youth-republic` and `zahraos`.

## Global Constraints

- Never use native HTML `<select>` in ZahraOS; keep using `@/components/ui/Select`.
- `PAGE_SIZE = 25` on both pages, matching `volunteers/page.tsx` and `identity/page.tsx`.
- Pagination footer renders only when `total > PAGE_SIZE`, showing `Showing {rangeStart}–{rangeEnd} of {total}` and `Previous` / `Next` buttons (`btn btn-secondary btn-sm`).
- Reset `offset` to `0` whenever `organizationId`, `search`, `status`, or `drive` filter changes.
- Preserve existing `canViewDrives` permission gating when loading `listOpportunities` for the drive filter dropdown.

## Review Focus

- `list-applications` with `status: "pending_review"` must match legacy `"submitted"` and `"under_review"` rows in addition to `"pending_review"`.
- `list-activity-hours` with `verificationStatus: "pending"` must match both `"recorded"` and `"pending"` rows.
- Searching with special characters or no matches (e.g., `"nonexistent-xyz"`) must return `{ ..., total: 0 }` cleanly without a PostgREST `.in.()` syntax error on empty ID lists.
- On `applications/page.tsx` and `hours/page.tsx`, clicking `Next` advances `offset` by 25 and clicking `Previous` decrements `offset` by 25 (clamped to 0), disabling `Previous` on page 1 and `Next` on the last page.
- Changing any filter (search, drive, status) while on page 2+ resets `offset` to `0` so the user does not land on an empty page.

---

### Task 1: Server-side `pending_review` bucket and `search` in `list-applications` (`youth-republic`)

**Files:**
- Modify: `backend/supabase/functions/list-applications/handler.ts`
- Test: `backend/supabase/functions/list-applications/handler.test.ts`

**Interfaces:**
- Consumes: `ListApplicationsInput` (`organizationId`, `opportunityId?`, `status?`, `search?`, `limit?`, `offset?`)
- Produces: `listApplications(supabase, staffClaims, input): Promise<ListApplicationsResult>`

- [ ] **Step 1: Write failing tests in `backend/supabase/functions/list-applications/handler.test.ts`**
  - Test `listApplications` with `status: "pending_review"` returns `"pending_review"`, `"submitted"`, and `"under_review"` rows (and excludes `"selected"`/`"rejected"`).
  - Test `listApplications` with `search` matches `applicant_name`, `volunteers.full_name`, `volunteers.volunteer_code`, or `opportunities.name`, and returns `{ applications: [], total: 0 }` when nothing matches.

- [ ] **Step 2: Run Deno test to verify failure**
  Run: `cd backend/supabase && set -a; source ../.env; set +a && deno test --allow-net --allow-env functions/list-applications/handler.test.ts`
  Expected: FAIL on the new assertions.

- [ ] **Step 3: Implement `search` and `pending_review` status bucket in `backend/supabase/functions/list-applications/handler.ts`**
  - Add `search?: string` to `ListApplicationsInput`.
  - When `input.status === "pending_review"`, apply `.in("status", ["pending_review", "submitted", "under_review"])`; otherwise if `input.status` is set (and `!== "all"`), apply `.eq("status", input.status)`.
  - When `input.search?.trim()` is non-empty, query `volunteers` (`full_name.ilike.%term%,volunteer_code.ilike.%term%`) and `opportunities` (`organization_id = input.organizationId`, `name.ilike.%term%`) for matching IDs, then apply `.or(...)` with `applicant_name.ilike.%term%`, `volunteer_id.in.(...)` (if non-empty), and `opportunity_id.in.(...)` (if non-empty).

- [ ] **Step 4: Run Deno tests to verify pass**
  Run: `cd backend/supabase && set -a; source ../.env; set +a && deno test --allow-net --allow-env functions/list-applications/`
  Expected: PASS.

- [ ] **Step 5: Commit in `youth-republic` worktree**

---

### Task 2: Server-side `verificationStatus`, `opportunityId`, and `search` in `list-activity-hours` (`youth-republic`)

**Files:**
- Modify: `backend/supabase/functions/list-activity-hours/handler.ts`
- Test: `backend/supabase/functions/list-activity-hours/handler.test.ts`

**Interfaces:**
- Consumes: `ListActivityHoursInput` (`organizationId`, `activityType?`, `participationStatus?`, `verificationStatus?`, `opportunityId?`, `search?`, `ids?`, `limit?`, `offset?`)
- Produces: `listActivityHours(supabase, staffClaims, input): Promise<ListActivityHoursResult>`

- [ ] **Step 1: Write failing tests in `backend/supabase/functions/list-activity-hours/handler.test.ts`**
  - Test `verificationStatus: "pending"` returns both `"recorded"` and `"pending"` rows (and excludes `"verified"`), while `verificationStatus: "verified"` returns only `"verified"`.
  - Test `opportunityId` filters to that opportunity.
  - Test `search` matches `volunteers.full_name`, `volunteers.volunteer_code`, or `opportunities.name`, and returns `{ activity: [], total: 0 }` when nothing matches.

- [ ] **Step 2: Run Deno test to verify failure**
  Run: `cd backend/supabase && set -a; source ../.env; set +a && deno test --allow-net --allow-env functions/list-activity-hours/handler.test.ts`
  Expected: FAIL on the new assertions.

- [ ] **Step 3: Implement `verificationStatus`, `opportunityId`, and `search` in `backend/supabase/functions/list-activity-hours/handler.ts`**
  - Add `verificationStatus?: string`, `opportunityId?: string`, `search?: string` to `ListActivityHoursInput`.
  - Apply `opportunityId` filter (intersecting with `opportunityIdFilter` if `activityType` or `chapterIds` is set).
  - When `input.verificationStatus === "pending"`, apply `.in("verification_status", ["recorded", "pending"])`; otherwise if `input.verificationStatus` is set (and `!== "all"`), apply `.eq("verification_status", input.verificationStatus)`.
  - When `input.search?.trim()` is non-empty, query `volunteers` and `opportunities` for matching IDs; if both are empty return `{ activity: [], total: 0 }`, otherwise `.or(...)` over `volunteer_id.in.(...)` and `opportunity_id.in.(...)`.

- [ ] **Step 4: Run Deno tests to verify pass**
  Run: `cd backend/supabase && set -a; source ../.env; set +a && deno test --allow-net --allow-env functions/list-activity-hours/`
  Expected: PASS.

- [ ] **Step 5: Commit in `youth-republic` worktree**

---

### Task 3: Server-side filtering & pagination on `/youth-republic/applications` (`zahraos`)

**Files:**
- Modify: `lib/youthRepublicFunctions.ts` (`ListApplicationsPayload`, `ListActivityHoursPayload`)
- Modify: `app/youth-republic/applications/page.tsx`
- Test: `app/youth-republic/applications/page.test.tsx`

**Interfaces:**
- Consumes: `listApplications({ organizationId, opportunityId?, status?, search?, limit: 25, offset }, staffToken)`
- Consumes: `listOpportunities({ organizationId }, staffToken)` (when `perms.canViewDrives`)

- [ ] **Step 1: Write failing tests in `app/youth-republic/applications/page.test.tsx`**
  - Test pagination: when `total` is 30 and page 1 returns 25 items, `Showing 1–25 of 30` is shown, `Previous` is disabled, `Next` is enabled; clicking `Next` calls `listApplications` with `offset: 25, limit: 25`; clicking `Previous` returns to `offset: 0`.
  - Test filter reset: changing status or search resets `offset` to `0`.

- [ ] **Step 2: Run Vitest to verify failure**
  Run: `npx vitest run app/youth-republic/applications/page.test.tsx`
  Expected: FAIL on missing pagination controls.

- [ ] **Step 3: Update `lib/youthRepublicFunctions.ts` and `app/youth-republic/applications/page.tsx`**
  - Add `search?: string` to `ListApplicationsPayload` and `verificationStatus?: string`, `opportunityId?: string`, `search?: string` to `ListActivityHoursPayload`.
  - In `applications/page.tsx`: add `PAGE_SIZE = 25`, `offset`, debounced `debouncedSearch`, pass `{ organizationId, opportunityId: driveFilter !== "all" ? driveFilter : undefined, status: statusFilter !== "all" ? statusFilter : undefined, search: debouncedSearch || undefined, limit: PAGE_SIZE, offset }` to `listApplications`.
  - Fetch `listOpportunities` when `perms.canViewDrives` for `driveOptions` (falling back to loaded applications if not available).
  - Reset `offset` to `0` on org, drive, status, or search change.
  - Render the `Showing {rangeStart}–{rangeEnd} of {total}` + `Previous` / `Next` footer when `total > PAGE_SIZE`.

- [ ] **Step 4: Run Vitest to verify pass**
  Run: `npx vitest run app/youth-republic/applications/page.test.tsx`
  Expected: PASS.

- [ ] **Step 5: Commit in `zahraos` worktree**

---

### Task 4: Server-side filtering & pagination on `/youth-republic/hours` (`zahraos`)

**Files:**
- Modify: `app/youth-republic/hours/page.tsx`
- Test: `app/youth-republic/hours/page.test.tsx`

**Interfaces:**
- Consumes: `listActivityHours({ organizationId, opportunityId?, verificationStatus?, search?, limit: 25, offset }, staffToken)`

- [ ] **Step 1: Write failing tests in `app/youth-republic/hours/page.test.tsx`**
  - Test pagination: when `total` is 30 and page 1 returns 25 items, `Showing 1–25 of 30` is shown, `Previous` is disabled, `Next` is enabled; clicking `Next` calls `listActivityHours` with `offset: 25, limit: 25`; clicking `Previous` returns to `offset: 0`.
  - Test filter reset: changing status or search resets `offset` to `0`.

- [ ] **Step 2: Run Vitest to verify failure**
  Run: `npx vitest run app/youth-republic/hours/page.test.tsx`
  Expected: FAIL on missing pagination controls.

- [ ] **Step 3: Update `app/youth-republic/hours/page.tsx`**
  - Add `PAGE_SIZE = 25`, `offset`, debounced `debouncedSearch`.
  - Split `listOpportunities` into its own SWR (cached per org when `perms.canViewDrives`) so changing page/filters does not re-fetch opportunities, and use `opportunities` (`id` / `name`) for the Drive filter `Select` (`selectedDrive` holds `opportunityId` or `"all"`).
  - Pass `{ organizationId, opportunityId: selectedDrive !== "all" ? selectedDrive : undefined, verificationStatus: selectedStatus !== "all" ? selectedStatus : undefined, search: debouncedSearch || undefined, limit: PAGE_SIZE, offset }` to `listActivityHours`.
  - Reset `offset` to `0` on org, drive, status, or search change.
  - Render the `Showing {rangeStart}–{rangeEnd} of {total}` + `Previous` / `Next` footer when `total > PAGE_SIZE`.

- [ ] **Step 4: Run full Vitest + typecheck in `zahraos` worktree**
  Run: `npx vitest run app/youth-republic/hours/page.test.tsx app/youth-republic/applications/page.test.tsx && npm run typecheck` (or `npx tsc --noEmit`)
  Expected: PASS.

- [ ] **Step 5: Commit in `zahraos` worktree**
