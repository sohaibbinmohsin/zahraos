import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { SupabaseClient } from "@supabase/supabase-js";
import { reviewDriveApproval, type DriveApprovalDeps } from "./handler.ts";

interface MockDbState {
  staff: Array<{
    id: string;
    email: string | null;
    platform_owner: boolean;
    status: string;
    youth_republic_volunteer_id?: string | null;
  }>;
  staff_org_roles: Array<{
    staff_id: string;
    organization_id: string;
    org_tier: string | null;
  }>;
  staff_role_assignments: Array<{
    staff_id: string;
    organization_id: string;
    role_id: string;
    scope_kind: string;
    chapter_id: string | null;
  }>;
  roles: Array<{
    id: string;
    name: string;
    modules: { key: string } | null;
  }>;
  chapters: Array<{
    id: string;
    organization_id: string;
    city: string | null;
  }>;
}

function createMockSupabase(state: MockDbState): SupabaseClient {
  function applyFilters(
    rows: Array<Record<string, unknown>>,
    filters: Array<{ op: "eq" | "in"; col: string; val: unknown }>,
  ) {
    return rows.filter((row) =>
      filters.every((f) => {
        if (f.op === "eq") return row[f.col] === f.val;
        if (f.op === "in") return Array.isArray(f.val) && f.val.includes(row[f.col]);
        return true;
      })
    );
  }

  return {
    from(table: keyof MockDbState) {
      const filters: Array<{ op: "eq" | "in"; col: string; val: unknown }> = [];
      let singleMode = false;

      const builder = {
        select(_columns: string) {
          return builder;
        },
        eq(col: string, val: unknown) {
          filters.push({ op: "eq", col, val });
          return builder;
        },
        in(col: string, val: unknown[]) {
          filters.push({ op: "in", col, val });
          return builder;
        },
        single() {
          singleMode = true;
          return builder;
        },
        then<TResult1 = unknown, TResult2 = never>(
          onfulfilled?: ((value: { data: unknown; error: unknown }) => TResult1 | PromiseLike<TResult1>) | null,
          onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
        ) {
          const rows = applyFilters(
            (state[table] ?? []) as Array<Record<string, unknown>>,
            filters,
          );
          const result = singleMode
            ? rows.length === 1
              ? { data: rows[0], error: null }
              : { data: null, error: { message: "not_found" } }
            : { data: rows, error: null };
          return Promise.resolve(result).then(onfulfilled, onrejected);
        },
      };

      return builder;
    },
  } as unknown as SupabaseClient;
}

const ORG_ID = "org-1";
const OPP_ID = "opp-1";
const CHAPTER_LAHORE = "chap-lhr";
const CHAPTER_KARACHI = "chap-khi";

const ROLES: MockDbState["roles"] = [
  { id: "role-chapter", name: "Chapter Lead", modules: { key: "youth-republic" } },
  { id: "role-city", name: "City Lead", modules: { key: "youth-republic" } },
  { id: "role-org-admin", name: "Org Admin", modules: { key: "youth-republic" } },
];

const CHAPTERS: MockDbState["chapters"] = [
  { id: CHAPTER_LAHORE, organization_id: ORG_ID, city: "Lahore" },
  { id: CHAPTER_KARACHI, organization_id: ORG_ID, city: "Karachi" },
];

function baseState(): MockDbState {
  return {
    staff: [
      { id: "city-lhr", email: "city.lhr@example.com", platform_owner: false, status: "active" },
      { id: "city-lhr-2", email: "city.lhr2@example.com", platform_owner: false, status: "active" },
      { id: "chap-lhr-lead", email: "chap.lhr@example.com", platform_owner: false, status: "active" },
      { id: "chap-khi-lead", email: "chap.khi@example.com", platform_owner: false, status: "active" },
      { id: "org-admin", email: "org.admin@example.com", platform_owner: false, status: "active" },
      { id: "inactive-chap", email: "inactive@example.com", platform_owner: false, status: "inactive" },
    ],
    staff_org_roles: [
      { staff_id: "org-admin", organization_id: ORG_ID, org_tier: "admin" },
    ],
    staff_role_assignments: [
      { staff_id: "city-lhr", organization_id: ORG_ID, role_id: "role-city", scope_kind: "chapter", chapter_id: CHAPTER_LAHORE },
      { staff_id: "city-lhr-2", organization_id: ORG_ID, role_id: "role-city", scope_kind: "chapter", chapter_id: CHAPTER_LAHORE },
      { staff_id: "chap-lhr-lead", organization_id: ORG_ID, role_id: "role-chapter", scope_kind: "chapter", chapter_id: CHAPTER_LAHORE },
      { staff_id: "chap-khi-lead", organization_id: ORG_ID, role_id: "role-chapter", scope_kind: "chapter", chapter_id: CHAPTER_KARACHI },
      { staff_id: "org-admin", organization_id: ORG_ID, role_id: "role-org-admin", scope_kind: "org_wide", chapter_id: null },
      { staff_id: "inactive-chap", organization_id: ORG_ID, role_id: "role-chapter", scope_kind: "chapter", chapter_id: CHAPTER_LAHORE },
    ],
    roles: ROLES,
    chapters: CHAPTERS,
  };
}

function makeDeps(opportunity: Record<string, unknown>) {
  const calls: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];
  let signedGrantArgs: Record<string, unknown> | null = null;

  const deps: DriveApprovalDeps = {
    functionsUrlForModuleImpl: () => "https://yr.example.com/functions/v1",
    mintStaffTokenImpl: async (_supabase, staffId) => `staff-jwt-for-${staffId}`,
    signDriveApprovalGrantImpl: async (params) => {
      signedGrantArgs = params as unknown as Record<string, unknown>;
      return `grant-for-${params.opportunityId}-${params.decision}`;
    },
    fetchImpl: async (input, init) => {
      const url = String(input);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      calls.push({ url, headers, body });

      if (url.endsWith("/get-opportunity-detail")) {
        return new Response(JSON.stringify(opportunity), { status: 200 });
      }
      if (url.endsWith("/update-opportunity")) {
        return new Response(JSON.stringify({ opportunityId: body.opportunityId }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "unexpected_url" }), { status: 500 });
    },
  };

  return { deps, calls, getSignedGrantArgs: () => signedGrantArgs };
}

Deno.test("City Lead approves Chapter Lead's pending_approval online drive with city resolved via chapters.city", async () => {
  const supabase = createMockSupabase(baseState());
  const { deps, calls, getSignedGrantArgs } = makeDeps({
    id: OPP_ID,
    orgId: ORG_ID,
    chapterId: CHAPTER_LAHORE,
    city: null,
    isOnline: true,
    computedStatus: "pending_approval",
    submittedByStaffId: "chap-lhr-lead",
    createdBy: "chap-lhr-lead",
  });

  const result = await reviewDriveApproval(
    supabase,
    { staffId: "city-lhr", platformOwner: false },
    { organizationId: ORG_ID, opportunityId: OPP_ID, decision: "approved" },
    deps,
  );

  assertEquals(result, {
    opportunityId: OPP_ID,
    decision: "approved",
    statusOverride: "open",
  });
  assertEquals(getSignedGrantArgs(), {
    opportunityId: OPP_ID,
    organizationId: ORG_ID,
    decision: "approved",
    reviewerStaffId: "city-lhr",
    rejectionReason: null,
  });
  assertEquals(calls.length, 2);
  assertEquals(calls[1].headers["x-drive-approval-grant"], `grant-for-${OPP_ID}-approved`);
  assertEquals(calls[1].body, {
    opportunityId: OPP_ID,
    organizationId: ORG_ID,
    statusOverride: "open",
  });
});

Deno.test("City Lead rejects Chapter Lead's drive with rejectionReason", async () => {
  const supabase = createMockSupabase(baseState());
  const { deps, calls, getSignedGrantArgs } = makeDeps({
    id: OPP_ID,
    orgId: ORG_ID,
    chapterId: CHAPTER_LAHORE,
    city: "Lahore",
    computedStatus: "pending_approval",
    submittedByStaffId: "chap-lhr-lead",
    createdBy: null,
  });

  const result = await reviewDriveApproval(
    supabase,
    { staffId: "city-lhr", platformOwner: false },
    {
      organizationId: ORG_ID,
      opportunityId: OPP_ID,
      decision: "rejected",
      rejectionReason: "  Missing venue details  ",
    },
    deps,
  );

  assertEquals(result, {
    opportunityId: OPP_ID,
    decision: "rejected",
    statusOverride: "rejected",
  });
  assertEquals(getSignedGrantArgs(), {
    opportunityId: OPP_ID,
    organizationId: ORG_ID,
    decision: "rejected",
    reviewerStaffId: "city-lhr",
    rejectionReason: "Missing venue details",
  });
  assertEquals(calls[1].body, {
    opportunityId: OPP_ID,
    organizationId: ORG_ID,
    statusOverride: "rejected",
    rejectionReason: "Missing venue details",
  });
});

Deno.test("City Lead denied (403) on another City Lead's drive", async () => {
  const supabase = createMockSupabase(baseState());
  const { deps } = makeDeps({
    id: OPP_ID,
    orgId: ORG_ID,
    chapterId: CHAPTER_LAHORE,
    city: "Lahore",
    computedStatus: "pending_approval",
    submittedByStaffId: "city-lhr-2",
  });

  await assertRejects(
    () =>
      reviewDriveApproval(
        supabase,
        { staffId: "city-lhr", platformOwner: false },
        { organizationId: ORG_ID, opportunityId: OPP_ID, decision: "approved" },
        deps,
      ),
    Error,
    "forbidden",
  );
});

Deno.test("City Lead denied (403) on own drive", async () => {
  const supabase = createMockSupabase(baseState());
  const { deps } = makeDeps({
    id: OPP_ID,
    orgId: ORG_ID,
    chapterId: CHAPTER_LAHORE,
    city: "Lahore",
    computedStatus: "pending_approval",
    submittedByStaffId: "city-lhr",
  });

  await assertRejects(
    () =>
      reviewDriveApproval(
        supabase,
        { staffId: "city-lhr", platformOwner: false },
        { organizationId: ORG_ID, opportunityId: OPP_ID, decision: "approved" },
        deps,
      ),
    Error,
    "forbidden",
  );
});

Deno.test("City Lead denied (403) on wrong city drive", async () => {
  const supabase = createMockSupabase(baseState());
  const { deps } = makeDeps({
    id: OPP_ID,
    orgId: ORG_ID,
    chapterId: CHAPTER_KARACHI,
    city: "Karachi",
    computedStatus: "pending_approval",
    submittedByStaffId: "chap-khi-lead",
  });

  await assertRejects(
    () =>
      reviewDriveApproval(
        supabase,
        { staffId: "city-lhr", platformOwner: false },
        { organizationId: ORG_ID, opportunityId: OPP_ID, decision: "approved" },
        deps,
      ),
    Error,
    "forbidden",
  );
});

Deno.test("City Lead denied (403) when submitter is missing or deactivated (fail-closed)", async () => {
  const supabase = createMockSupabase(baseState());
  const missingSubmitter = makeDeps({
    id: OPP_ID,
    orgId: ORG_ID,
    chapterId: CHAPTER_LAHORE,
    city: "Lahore",
    computedStatus: "pending_approval",
    submittedByStaffId: "deleted-staff-id",
    createdBy: null,
  });

  await assertRejects(
    () =>
      reviewDriveApproval(
        supabase,
        { staffId: "city-lhr", platformOwner: false },
        { organizationId: ORG_ID, opportunityId: OPP_ID, decision: "approved" },
        missingSubmitter.deps,
      ),
    Error,
    "forbidden",
  );

  const deactivatedSubmitter = makeDeps({
    id: OPP_ID,
    orgId: ORG_ID,
    chapterId: CHAPTER_LAHORE,
    city: "Lahore",
    computedStatus: "pending_approval",
    submittedByStaffId: "inactive-chap",
  });

  await assertRejects(
    () =>
      reviewDriveApproval(
        supabase,
        { staffId: "city-lhr", platformOwner: false },
        { organizationId: ORG_ID, opportunityId: OPP_ID, decision: "approved" },
        deactivatedSubmitter.deps,
      ),
    Error,
    "forbidden",
  );
});

Deno.test("Org Admin approves City Lead's drive and missing/deactivated-submitter drives", async () => {
  const supabase = createMockSupabase(baseState());

  for (const submittedByStaffId of ["city-lhr", "deleted-staff-id", "inactive-chap"]) {
    const { deps, calls } = makeDeps({
      id: OPP_ID,
      orgId: ORG_ID,
      chapterId: CHAPTER_LAHORE,
      city: "Lahore",
      computedStatus: "pending_approval",
      submittedByStaffId,
    });

    const result = await reviewDriveApproval(
      supabase,
      { staffId: "org-admin", platformOwner: false },
      { organizationId: ORG_ID, opportunityId: OPP_ID, decision: "approved" },
      deps,
    );

    assertEquals(result.statusOverride, "open");
    assertEquals(calls.length, 2);
  }
});

Deno.test("Chapter Lead denied (403)", async () => {
  const supabase = createMockSupabase(baseState());
  const { deps } = makeDeps({
    id: OPP_ID,
    orgId: ORG_ID,
    chapterId: CHAPTER_LAHORE,
    city: "Lahore",
    computedStatus: "pending_approval",
    submittedByStaffId: "inactive-chap",
  });

  await assertRejects(
    () =>
      reviewDriveApproval(
        supabase,
        { staffId: "chap-lhr-lead", platformOwner: false },
        { organizationId: ORG_ID, opportunityId: OPP_ID, decision: "approved" },
        deps,
      ),
    Error,
    "forbidden",
  );
});

Deno.test("Rejects when drive is not pending_approval", async () => {
  const supabase = createMockSupabase(baseState());
  const { deps, calls } = makeDeps({
    id: OPP_ID,
    orgId: ORG_ID,
    chapterId: CHAPTER_LAHORE,
    city: "Lahore",
    computedStatus: "open",
    submittedByStaffId: "chap-lhr-lead",
  });

  await assertRejects(
    () =>
      reviewDriveApproval(
        supabase,
        { staffId: "org-admin", platformOwner: false },
        { organizationId: ORG_ID, opportunityId: OPP_ID, decision: "approved" },
        deps,
      ),
    Error,
    "not_pending_approval",
  );
  assertEquals(calls.length, 1);
});
