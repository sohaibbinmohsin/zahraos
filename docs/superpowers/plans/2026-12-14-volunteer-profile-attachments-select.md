# Volunteer Full Profile, Form Attachments & Responsive Select Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix form attachment opening in Application Review, make the custom Select dropdown viewport-responsive, and introduce a rich, unified Candidate Profile (with DOB/age, CNIC/doc, institution/degree, Rizq chapter, emergency/guardian contacts, and avatar) plus Prior Engagement tab in Applications and Verified Hours duplicate-check in Hours Verification.

**Architecture:** Enrich `youth-republic` edge functions (`list-volunteers`, `get-volunteer-detail`, `list-applications`, `list-activity-hours`) to project all collected volunteer profile fields and chapter affiliation. In `zahraos`, build a shared `CandidateProfileCard` component used across Applications, Hours Verification, and Volunteers, lazy-load `getVolunteerDetail` inside `ApplicationReviewDrawer` and `AdjustHoursDrawer`, wire `getAttachment` in `ApplicationReviewDrawer` with image lightbox / file open, and add viewport-edge alignment to `Select`.

**Tech Stack:** TypeScript, Deno / Supabase Edge Functions (`youth-republic`), Next.js 16 / React 19 / Tailwind CSS / Vitest (`zahraos`).

## Global Constraints

- Work only inside isolated git worktrees (`../.worktrees/youth-republic-full-profile` and `../.worktrees/zahraos-volunteer-profile`); never edit `main` directly.
- Commit with `Sohaib Bin Mohsin <62615453+sohaibbinmohsin@users.noreply.github.com>`.
- Use custom `Select` (`@/components/ui/Select`) — never native `<select>`.
- All `youth-republic` edge functions must preserve backward-compatible response fields (new fields are additive/optional where callers construct fixtures).

## Review Focus

- Missing/null optional volunteer fields (`dob`, `profile_picture_url`, `emergency_contact`, `guardian_*`, `chapterName`) must render cleanly with initials fallback and no `NaN` age.
- `ApplicationReviewDrawer` switching between candidates must not leak stale `getVolunteerDetail` or `getAttachment` results from a previous application.
- Non-image form attachments (e.g. PDFs) must open/download via signed URL instead of rendering a broken `<img>` tag, while image attachments open in a lightbox.
- `AdjustHoursDrawer` duplicate detection must highlight verified shifts on the same drive or same date without crashing when `volunteerId` is absent.
- `Select` dropdown menu opened near the right edge of a narrow viewport (360px) must clamp within `calc(100vw - 2rem)` and flip/align inward so no option text is clipped off-screen.

---

### Task 1: Enrich `youth-republic` Edge Functions with Full Volunteer Profile & Chapter Data

**Files:**
- Modify: `youth-republic/backend/supabase/functions/list-volunteers/handler.ts`
- Modify: `youth-republic/backend/supabase/functions/get-volunteer-detail/handler.ts`
- Modify: `youth-republic/backend/supabase/functions/list-applications/handler.ts`
- Modify: `youth-republic/backend/supabase/functions/list-activity-hours/handler.ts`
- Test: `youth-republic/backend/supabase/functions/*/handler.test.ts` / `unit.test.ts`

**Interfaces:**
- Produces enriched volunteer fields on `VolunteerSummary`, `VolunteerDetail`, `ApplicationListRow`, and `ActivityListRow`:
  - `dob?: string | null`
  - `gender?: string | null`
  - `idDocType?: string | null`
  - `idDocNumber?: string | null`
  - `degreeProgram?: string | null`
  - `emergencyContact?: { name: string; phone: string } | null`
  - `guardianName?: string | null`
  - `guardianContact?: string | null`
  - `profilePictureUrl?: string | null`
  - `chapterName?: string | null`
  - Plus on `ApplicationListRow`: `volunteerCity?: string | null`, `volunteerProvince?: string | null`, `volunteerInstitution?: string | null`, `volunteerInstitutionBranch?: string | null`
  - Plus on `ActivityListRow`: `volunteerProvince?: string | null`, `volunteerInstitution?: string | null`, `volunteerInstitutionBranch?: string | null`, `volunteerStatus?: string | null`

- [ ] **Step 1: Update `list-volunteers/handler.ts` and `get-volunteer-detail/handler.ts`**
  Select `dob, gender, id_doc_type, id_doc_number, degree_program, emergency_contact, guardian_name, guardian_contact, profile_picture_url` from `volunteers`. Resolve `chapterName` from `volunteer_chapter_link` (ordered by `linked_at desc`) or `chapter_team_members` (with `chapters(name)`).
- [ ] **Step 2: Update `list-applications/handler.ts` and `list-activity-hours/handler.ts`**
  Expand the `volunteers(...)` embedded select to include `dob, gender, city, province, institution, institution_branch, degree_program, id_doc_type, id_doc_number, emergency_contact, guardian_name, guardian_contact, profile_picture_url` and batch-resolve `chapterName` per `volunteer_id` for the returned page.
- [ ] **Step 3: Update/add unit tests in `youth-republic` and commit**
  Verify TypeScript/unit tests and commit on `feat/full-volunteer-profile-api`.

---

### Task 2: Fix Responsive `Select` Dropdown Menu (`zahraos`)

**Files:**
- Modify: `zahraos/components/ui/Select.tsx`
- Modify: `zahraos/app/globals.css`
- Test: `zahraos/components/ui/Select.test.tsx` (create if absent)

**Interfaces:**
- Consumes: `SelectProps` in `components/ui/Select.tsx`
- Produces: Viewport-aware `.ui-select-menu` that aligns to `right: 0` (via `is-align-end` class or inline style) when opening near the right viewport edge, constrains width to `min(340px, calc(100vw - 2rem))`, and wraps long option labels cleanly on narrow screens.

- [ ] **Step 1: Write failing test for right-edge alignment / long label rendering**
- [ ] **Step 2: Update `Select.tsx` to measure `rootRef.current.getBoundingClientRect()` on open and flip horizontal alignment when overflowing viewport right edge**
- [ ] **Step 3: Update `.ui-select-menu` and `.ui-select-option-label` in `app/globals.css`**
- [ ] **Step 4: Run vitest and commit**

---

### Task 3: Sync `zahraos` Types & Build Shared `CandidateProfileCard`

**Files:**
- Modify: `zahraos/lib/youthRepublicFunctions.ts`
- Create: `zahraos/components/youth-republic/CandidateProfileCard.tsx`
- Test: `zahraos/components/youth-republic/CandidateProfileCard.test.tsx`

**Interfaces:**
- Produces:
  - `calculateAge(dob: string | null | undefined): number | null`
  - `CandidateProfileData` interface (normalized shape usable from `VolunteerSummary`, `VolunteerDetail`, `ApplicationListRow`, or `ActivityListRow`)
  - `CandidateProfileCard({ profile, statusBadge, subtitle, className }: CandidateProfileCardProps)`

- [ ] **Step 1: Update `VolunteerSummary`, `VolunteerDetail`, `ApplicationListRow`, `ActivityListRow` in `lib/youthRepublicFunctions.ts`**
- [ ] **Step 2: Write failing tests for `CandidateProfileCard` (avatar vs initials, DOB + calculated age, institution + degree, Rizq chapter, collapsible Emergency/Guardian/CNIC section)**
- [ ] **Step 3: Implement `CandidateProfileCard.tsx`**
- [ ] **Step 4: Run vitest and commit**

---

### Task 4: Fix Form Attachments, Add Full Profile & Prior Engagement Tab in `ApplicationReviewDrawer`

**Files:**
- Modify: `zahraos/components/youth-republic/ApplicationReviewDrawer.tsx`
- Modify: `zahraos/app/youth-republic/applications/page.tsx` (pass `organizationId` and `staffToken` to `ApplicationReviewDrawer`)
- Modify: `zahraos/app/youth-republic/applications/page.test.tsx`

**Interfaces:**
- Consumes: `CandidateProfileCard`, `getAttachment`, `getVolunteerDetail`
- Produces:
  - Interactive attachments in `ApplicationReviewDrawer` (fetches signed URLs via `getAttachment`; images show thumbnail + lightbox; non-images show View/Open link in new tab)
  - Two tabs: `Application & Responses` and `Prior Engagement` (lazy-loads `getVolunteerDetail` when drawer opens, shows accredited hours, completed drives, prior applications, and shift logs)

- [ ] **Step 1: Write failing tests in `applications/page.test.tsx` for attachment opening/lightbox and Prior Engagement tab**
- [ ] **Step 2: Update `ApplicationReviewDrawer.tsx` and `applications/page.tsx`**
- [ ] **Step 3: Run vitest and commit**

---

### Task 5: Update `AdjustHoursDrawer` (Full Profile + Verified Hours Duplicate Check) and Volunteers Views

**Files:**
- Modify: `zahraos/components/youth-republic/AdjustHoursDrawer.tsx`
- Modify: `zahraos/app/youth-republic/hours/page.tsx` (pass `organizationId` to `AdjustHoursDrawer`)
- Modify: `zahraos/app/youth-republic/hours/page.test.tsx`
- Modify: `zahraos/components/youth-republic/VolunteerProfileDrawer.tsx`
- Modify: `zahraos/app/youth-republic/volunteers/[id]/page.tsx`

**Interfaces:**
- Consumes: `CandidateProfileCard`, `getVolunteerDetail`
- Produces:
  - `AdjustHoursDrawer` renders `CandidateProfileCard` and a **Verified Hours History** section showing the volunteer's already-verified shifts, with shifts matching `activityRow.opportunityName` or `activityRow.activityDate` pinned and badged (`Same Drive` / `Same Date`) + filter toggle (`Matching Drive/Date` vs `All Verified`).
  - `VolunteerProfileDrawer` and `volunteers/[id]/page.tsx` render `CandidateProfileCard`.

- [ ] **Step 1: Write failing tests in `hours/page.test.tsx` for duplicate verified-hours highlighting and full profile rendering**
- [ ] **Step 2: Update `AdjustHoursDrawer.tsx`, `hours/page.tsx`, `VolunteerProfileDrawer.tsx`, `volunteers/[id]/page.tsx`**
- [ ] **Step 3: Run full `npm test` and `npm run build` in `zahraos`, commit, push both branches, and open PRs**
