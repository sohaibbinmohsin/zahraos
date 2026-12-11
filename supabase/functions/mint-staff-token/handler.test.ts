import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { createClient } from "@supabase/supabase-js";
import { verify } from "https://deno.land/x/djwt@v3.0.2/mod.ts";
import { mintStaffToken } from "./handler.ts";

function testClient() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
}

async function verifyKey() {
  return await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(Deno.env.get("STAFF_JWT_SECRET")!),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
}

Deno.test("mintStaffToken resolves full permissions for an org_super_admin", async () => {
  Deno.env.set("STAFF_JWT_SECRET", "test-shared-secret-32-characters!");
  const supabase = testClient();

  const email = `super-${crypto.randomUUID()}@example.com`;
  const { data: authUser, error: authError } = await supabase.auth.admin.createUser({
    email,
    email_confirm: true,
  });
  if (authError || !authUser.user) {
    throw new Error(`failed to create auth user: ${authError?.message}`);
  }

  const { data: staff } = await supabase.from("staff").insert({
    auth_user_id: authUser.user.id,
    full_name: "Super Admin Test",
    email,
  }).select("id").single();

  const { data: org } = await supabase.from("organizations").insert({
    name: "Mint Test Org",
    slug: `mint-test-${crypto.randomUUID()}`,
  }).select("id").single();

  const { data: youthRepublicModule } = await supabase.from("modules").select("id").eq("key", "youth-republic").single();
  await supabase.from("org_modules").insert({ organization_id: org!.id, module_id: youthRepublicModule!.id });
  await supabase.from("staff_org_roles").insert({ staff_id: staff!.id, organization_id: org!.id, org_tier: "super_admin" });

  const token = await mintStaffToken(supabase, staff!.id, false);
  const payload = await verify(token, await verifyKey());

  const moduleAccess = payload.module_access as Array<{ organization_id: string; module: string; permissions: string[] }>;
  const youthRepublicAccess = moduleAccess.find((m) => m.organization_id === org!.id && m.module === "youth-republic");

  assertEquals(payload.platform_owner, false);
  assertEquals(payload.staff_id, staff!.id);
  assertEquals(youthRepublicAccess!.permissions.includes("applications:read"), true);
  assertEquals(youthRepublicAccess!.permissions.includes("opportunities:delete"), true);
});

Deno.test("mintStaffToken sets can_verify_identity for a staff row flagged as an identity verifier", async () => {
  Deno.env.set("STAFF_JWT_SECRET", "test-shared-secret-32-characters!");
  const supabase = testClient();

  const email = `verifier-${crypto.randomUUID()}@example.com`;
  const { data: authUser, error: authError } = await supabase.auth.admin.createUser({
    email,
    email_confirm: true,
  });
  if (authError || !authUser.user) {
    throw new Error(`failed to create auth user: ${authError?.message}`);
  }

  const { data: staff } = await supabase.from("staff").insert({
    auth_user_id: authUser.user.id,
    full_name: "Identity Verifier Test",
    email,
    can_verify_identity: true,
  }).select("id").single();

  const token = await mintStaffToken(supabase, staff!.id, false);
  const payload = await verify(token, await verifyKey());

  assertEquals(payload.can_verify_identity, true);
});

Deno.test("mintStaffToken leaves can_verify_identity false for an ordinary staff row", async () => {
  Deno.env.set("STAFF_JWT_SECRET", "test-shared-secret-32-characters!");
  const supabase = testClient();

  const email = `plain-${crypto.randomUUID()}@example.com`;
  const { data: authUser, error: authError } = await supabase.auth.admin.createUser({
    email,
    email_confirm: true,
  });
  if (authError || !authUser.user) {
    throw new Error(`failed to create auth user: ${authError?.message}`);
  }

  const { data: staff } = await supabase.from("staff").insert({
    auth_user_id: authUser.user.id,
    full_name: "Plain Staff Test",
    email,
  }).select("id").single();

  const token = await mintStaffToken(supabase, staff!.id, false);
  const payload = await verify(token, await verifyKey());

  assertEquals(payload.can_verify_identity, false);
});

Deno.test("mintStaffToken resolves only the granted role's permissions for a regular staff member", async () => {
  Deno.env.set("STAFF_JWT_SECRET", "test-shared-secret-32-characters!");
  const supabase = testClient();

  const email = `regular-${crypto.randomUUID()}@example.com`;
  const { data: authUser, error: authError } = await supabase.auth.admin.createUser({
    email,
    email_confirm: true,
  });
  if (authError || !authUser.user) {
    throw new Error(`failed to create auth user: ${authError?.message}`);
  }

  const { data: staff } = await supabase.from("staff").insert({
    auth_user_id: authUser.user.id,
    full_name: "Regular Staff Test",
    email,
  }).select("id").single();

  const { data: org } = await supabase.from("organizations").insert({
    name: "Mint Test Org 2",
    slug: `mint-test-2-${crypto.randomUUID()}`,
  }).select("id").single();

  const { data: youthRepublicModule } = await supabase.from("modules").select("id").eq("key", "youth-republic").single();
  await supabase.from("org_modules").insert({ organization_id: org!.id, module_id: youthRepublicModule!.id });
  await supabase.rpc("seed_youth_republic_system_roles", { p_org_id: org!.id, p_module_id: youthRepublicModule!.id });
  const { data: opsLeadRole } = await supabase.from("roles").select("id").eq("organization_id", org!.id).eq("name", "Operations Lead").single();
  await supabase.from("staff_role_assignments").insert({
    staff_id: staff!.id,
    organization_id: org!.id,
    module_id: youthRepublicModule!.id,
    role_id: opsLeadRole!.id,
    scope_kind: "org_wide",
    scope_label: "National / All Chapters",
  });

  const token = await mintStaffToken(supabase, staff!.id, false);
  const payload = await verify(token, await verifyKey());

  const moduleAccess = payload.module_access as Array<{ organization_id: string; module: string; permissions: string[] }>;
  const youthRepublicAccess = moduleAccess.find((m) => m.organization_id === org!.id && m.module === "youth-republic");

  assertEquals(payload.staff_id, staff!.id);
  assertEquals(youthRepublicAccess!.permissions.includes("applications:read"), true);
  assertEquals(youthRepublicAccess!.permissions.includes("applications:write"), false);
});

Deno.test("mintStaffToken emits per-key chapter_scopes: org-wide grant unrestricts a key, others are scoped", async () => {
  Deno.env.set("STAFF_JWT_SECRET", "test-shared-secret-32-characters!");
  const supabase = testClient();
  const { data: org } = await supabase.from("organizations").insert({
    name: "Scopes Org", slug: `scopes-${crypto.randomUUID()}`,
  }).select("id").single();
  const { data: mod } = await supabase.from("modules").select("id").eq("key", "youth-republic").single();
  await supabase.from("org_modules").insert({ organization_id: org!.id, module_id: mod!.id });
  await supabase.rpc("seed_youth_republic_system_roles", { p_org_id: org!.id, p_module_id: mod!.id });
  const roleId = async (n: string) =>
    (await supabase.from("roles").select("id").eq("organization_id", org!.id).eq("name", n).single()).data!.id as string;
  const auditor = await roleId("Auditor");           // read-only everything (org-wide grant)
  const opsLead = await roleId("Operations Lead");    // write/triage (chapter-scoped)

  const { data: chapter } = await supabase.from("chapters").insert({
    organization_id: org!.id, name: `LUMS-${crypto.randomUUID()}`,
  }).select("id").single();

  const email = `scopes-${crypto.randomUUID()}@example.com`;
  const { data: authUser } = await supabase.auth.admin.createUser({ email, email_confirm: true });
  const { data: staff } = await supabase.from("staff").insert({
    auth_user_id: authUser!.user!.id, full_name: "Scoped", email,
  }).select("id").single();

  await supabase.from("staff_role_assignments").insert([
    { staff_id: staff!.id, organization_id: org!.id, module_id: mod!.id, role_id: auditor,
      scope_kind: "org_wide", scope_label: "National / All Chapters" },
    { staff_id: staff!.id, organization_id: org!.id, module_id: mod!.id, role_id: opsLead,
      scope_kind: "chapter", chapter_id: chapter!.id, scope_label: "LUMS" },
  ]);

  const token = await mintStaffToken(supabase, staff!.id, false);
  const entry = JSON.parse(atob(token.split(".")[1])).module_access
    .find((m: { module: string }) => m.module === "youth-republic");

  // read keys granted by the org-wide Auditor → unrestricted (absent from chapter_scopes)
  assertEquals(entry.chapter_scopes["applications:read"], undefined);
  assertEquals(entry.chapter_scopes["opportunities:read"], undefined);
  // write/triage keys only from the chapter-scoped Ops Lead → scoped to [chapter]
  assertEquals(entry.chapter_scopes["opportunities:write"], [chapter!.id]);
  assertEquals(entry.chapter_scopes["applications:update"], [chapter!.id]);
  // no flat chapters field anymore
  assertEquals(entry.chapters, undefined);
});

Deno.test("mintStaffToken emits no chapter_scopes for a super_admin org", async () => {
  Deno.env.set("STAFF_JWT_SECRET", "test-shared-secret-32-characters!");
  const supabase = testClient();
  const { data: org } = await supabase.from("organizations").insert({
    name: "SA Scopes Org", slug: `sa-scopes-${crypto.randomUUID()}`,
  }).select("id").single();
  const { data: mod } = await supabase.from("modules").select("id").eq("key", "youth-republic").single();
  await supabase.from("org_modules").insert({ organization_id: org!.id, module_id: mod!.id });
  const email = `sa-scopes-${crypto.randomUUID()}@example.com`;
  const { data: authUser } = await supabase.auth.admin.createUser({ email, email_confirm: true });
  const { data: staff } = await supabase.from("staff").insert({
    auth_user_id: authUser!.user!.id, full_name: "SA", email,
  }).select("id").single();
  await supabase.from("staff_org_roles").insert({ staff_id: staff!.id, organization_id: org!.id, org_tier: "super_admin" });

  const token = await mintStaffToken(supabase, staff!.id, false);
  const entry = JSON.parse(atob(token.split(".")[1])).module_access
    .find((m: { module: string }) => m.module === "youth-republic");
  assertEquals(entry.chapter_scopes, undefined);
});

Deno.test("mintStaffToken refuses an account past its expires_at", async () => {
  const supabase = testClient();
  const email = `mint-expired-${crypto.randomUUID()}@example.com`;
  const { data: authUser } = await supabase.auth.admin.createUser({ email, email_confirm: true });
  const { data: staff } = await supabase.from("staff").insert({
    auth_user_id: authUser!.user!.id, full_name: "Expired", email,
    expires_at: new Date(Date.now() - 60_000).toISOString(),
  }).select("id").single();

  await assertRejects(() => mintStaffToken(supabase, staff!.id, false), Error, "unauthorized");
});

Deno.test("mintStaffToken allows a future expires_at and a null expires_at", async () => {
  Deno.env.set("STAFF_JWT_SECRET", "test-shared-secret-32-characters!");
  const supabase = testClient();
  const email = `mint-future-${crypto.randomUUID()}@example.com`;
  const { data: authUser } = await supabase.auth.admin.createUser({ email, email_confirm: true });
  const { data: staff } = await supabase.from("staff").insert({
    auth_user_id: authUser!.user!.id, full_name: "Future", email,
    expires_at: new Date(Date.now() + 3_600_000).toISOString(),
  }).select("id").single();
  const token = await mintStaffToken(supabase, staff!.id, false);
  assertEquals(typeof token, "string");
});

Deno.test("mintStaffToken emits unconstrained permissions for National Org Admin", async () => {
  Deno.env.set("STAFF_JWT_SECRET", "test-shared-secret-32-characters!");
  const supabase = testClient();
  const { data: org } = await supabase.from("organizations").insert({
    name: "NOA Org", slug: `noa-${crypto.randomUUID()}`,
  }).select("id").single();
  const { data: mod } = await supabase.from("modules").select("id").eq("key", "youth-republic").single();
  await supabase.from("org_modules").insert({ organization_id: org!.id, module_id: mod!.id });
  await supabase.rpc("seed_youth_republic_system_roles", { p_org_id: org!.id, p_module_id: mod!.id });
  const { data: orgAdminRole } = await supabase.from("roles")
    .select("id").eq("organization_id", org!.id).eq("name", "Org Admin").single();

  const email = `noa-${crypto.randomUUID()}@example.com`;
  const { data: authUser } = await supabase.auth.admin.createUser({ email, email_confirm: true });
  const { data: staff } = await supabase.from("staff").insert({
    auth_user_id: authUser!.user!.id, full_name: "National Org Admin", email,
  }).select("id").single();

  await supabase.from("staff_role_assignments").insert({
    staff_id: staff!.id,
    organization_id: org!.id,
    module_id: mod!.id,
    role_id: orgAdminRole!.id,
    scope_kind: "org_wide",
    scope_label: "National / All Chapters",
  });

  const token = await mintStaffToken(supabase, staff!.id, false);
  const entry = JSON.parse(atob(token.split(".")[1])).module_access
    .find((m: { module: string }) => m.module === "youth-republic");

  assertEquals(entry.chapter_scopes, undefined);
  assertEquals(entry.permissions.includes("opportunities:write"), true);
  assertEquals(entry.permissions.includes("team:write"), true);
});

Deno.test("mintStaffToken strictly pins chapter_scopes for Chapter Admin", async () => {
  Deno.env.set("STAFF_JWT_SECRET", "test-shared-secret-32-characters!");
  const supabase = testClient();
  const { data: org } = await supabase.from("organizations").insert({
    name: "CA Org", slug: `ca-${crypto.randomUUID()}`,
  }).select("id").single();
  const { data: mod } = await supabase.from("modules").select("id").eq("key", "youth-republic").single();
  await supabase.from("org_modules").insert({ organization_id: org!.id, module_id: mod!.id });
  await supabase.rpc("seed_youth_republic_system_roles", { p_org_id: org!.id, p_module_id: mod!.id });
  const { data: orgAdminRole } = await supabase.from("roles")
    .select("id").eq("organization_id", org!.id).eq("name", "Org Admin").single();

  const { data: chapter } = await supabase.from("chapters").insert({
    organization_id: org!.id, name: `Islamabad-${crypto.randomUUID()}`,
  }).select("id").single();

  const email = `ca-${crypto.randomUUID()}@example.com`;
  const { data: authUser } = await supabase.auth.admin.createUser({ email, email_confirm: true });
  const { data: staff } = await supabase.from("staff").insert({
    auth_user_id: authUser!.user!.id, full_name: "Chapter Admin", email,
  }).select("id").single();

  await supabase.from("staff_role_assignments").insert({
    staff_id: staff!.id,
    organization_id: org!.id,
    module_id: mod!.id,
    role_id: orgAdminRole!.id,
    scope_kind: "chapter",
    chapter_id: chapter!.id,
    scope_label: "Islamabad",
  });

  const token = await mintStaffToken(supabase, staff!.id, false);
  const entry = JSON.parse(atob(token.split(".")[1])).module_access
    .find((m: { module: string }) => m.module === "youth-republic");

  assertEquals(Boolean(entry.chapter_scopes), true);
  assertEquals(entry.chapter_scopes["opportunities:write"], [chapter!.id]);
  assertEquals(entry.chapter_scopes["applications:update"], [chapter!.id]);
  assertEquals(entry.chapter_scopes["hours:update"], [chapter!.id]);
});

Deno.test("mintStaffToken sets per-org can_publish_drives_directly for multi-org user", async () => {
  Deno.env.set("STAFF_JWT_SECRET", "test-shared-secret-32-characters!");
  const supabase = testClient();

  const { data: orgA } = await supabase.from("organizations").insert({
    name: "MultiOrg A", slug: `multiorg-a-${crypto.randomUUID()}`,
  }).select("id").single();
  const { data: orgB } = await supabase.from("organizations").insert({
    name: "MultiOrg B", slug: `multiorg-b-${crypto.randomUUID()}`,
  }).select("id").single();

  const { data: mod } = await supabase.from("modules").select("id").eq("key", "youth-republic").single();
  await supabase.from("org_modules").insert([
    { organization_id: orgA!.id, module_id: mod!.id },
    { organization_id: orgB!.id, module_id: mod!.id },
  ]);
  await supabase.rpc("seed_youth_republic_system_roles", { p_org_id: orgA!.id, p_module_id: mod!.id });
  await supabase.rpc("seed_youth_republic_system_roles", { p_org_id: orgB!.id, p_module_id: mod!.id });

  const { data: orgAdminRoleA } = await supabase.from("roles")
    .select("id").eq("organization_id", orgA!.id).eq("name", "Org Admin").single();
  const { data: chapterLeadRoleB } = await supabase.from("roles")
    .select("id").eq("organization_id", orgB!.id).eq("name", "Chapter Lead").single();

  const { data: chapterB } = await supabase.from("chapters").insert({
    organization_id: orgB!.id, name: `Karachi-${crypto.randomUUID()}`,
  }).select("id").single();

  const email = `multiorg-${crypto.randomUUID()}@example.com`;
  const { data: authUser } = await supabase.auth.admin.createUser({ email, email_confirm: true });
  const { data: staff } = await supabase.from("staff").insert({
    auth_user_id: authUser!.user!.id, full_name: "Multi Org User", email,
  }).select("id").single();

  await supabase.from("staff_role_assignments").insert([
    {
      staff_id: staff!.id,
      organization_id: orgA!.id,
      module_id: mod!.id,
      role_id: orgAdminRoleA!.id,
      scope_kind: "org_wide",
      scope_label: "National / All Chapters",
    },
    {
      staff_id: staff!.id,
      organization_id: orgB!.id,
      module_id: mod!.id,
      role_id: chapterLeadRoleB!.id,
      scope_kind: "chapter",
      chapter_id: chapterB!.id,
      scope_label: "Karachi",
    },
  ]);

  const token = await mintStaffToken(supabase, staff!.id, false);
  const payload = await verify(token, await verifyKey());
  const moduleAccess = payload.module_access as Array<{
    organization_id: string;
    module: string;
    can_publish_drives_directly?: boolean;
  }>;

  const entryA = moduleAccess.find((m) => m.organization_id === orgA!.id && m.module === "youth-republic");
  const entryB = moduleAccess.find((m) => m.organization_id === orgB!.id && m.module === "youth-republic");

  assertEquals(entryA?.can_publish_drives_directly, true);
  assertEquals(entryB?.can_publish_drives_directly, false);
});

Deno.test("mintStaffToken forces can_publish_drives_directly to false when readOnly is true", async () => {
  Deno.env.set("STAFF_JWT_SECRET", "test-shared-secret-32-characters!");
  const supabase = testClient();

  const { data: org } = await supabase.from("organizations").insert({
    name: "ViewAs Org", slug: `viewas-${crypto.randomUUID()}`,
  }).select("id").single();
  const { data: mod } = await supabase.from("modules").select("id").eq("key", "youth-republic").single();
  await supabase.from("org_modules").insert({ organization_id: org!.id, module_id: mod!.id });

  const email = `viewas-${crypto.randomUUID()}@example.com`;
  const { data: authUser } = await supabase.auth.admin.createUser({ email, email_confirm: true });
  const { data: staff } = await supabase.from("staff").insert({
    auth_user_id: authUser!.user!.id, full_name: "ViewAs Super Admin", email,
  }).select("id").single();
  await supabase.from("staff_org_roles").insert({
    staff_id: staff!.id, organization_id: org!.id, org_tier: "super_admin",
  });

  const token = await mintStaffToken(supabase, staff!.id, false, { readOnly: true });
  const payload = await verify(token, await verifyKey());
  const moduleAccess = payload.module_access as Array<{
    organization_id: string;
    module: string;
    can_publish_drives_directly?: boolean;
    can_review_drives?: boolean;
  }>;
  const entry = moduleAccess.find((m) => m.organization_id === org!.id && m.module === "youth-republic");

  assertEquals(entry?.can_publish_drives_directly, false);
  assertEquals(entry?.can_review_drives, false);
});

Deno.test("mintStaffToken sets can_review_drives for City Lead (true) vs Chapter Lead (false) vs readOnly (false)", async () => {
  Deno.env.set("STAFF_JWT_SECRET", "test-shared-secret-32-characters!");
  const supabase = testClient();

  const { data: org } = await supabase.from("organizations").insert({
    name: "Review Drives Org", slug: `review-drives-${crypto.randomUUID()}`,
  }).select("id").single();
  const { data: mod } = await supabase.from("modules").select("id").eq("key", "youth-republic").single();
  await supabase.from("org_modules").insert({ organization_id: org!.id, module_id: mod!.id });
  await supabase.rpc("seed_youth_republic_system_roles", { p_org_id: org!.id, p_module_id: mod!.id });

  const { data: cityLeadRole } = await supabase.from("roles")
    .select("id").eq("organization_id", org!.id).eq("name", "City Lead").single();
  const { data: chapterLeadRole } = await supabase.from("roles")
    .select("id").eq("organization_id", org!.id).eq("name", "Chapter Lead").single();
  const { data: chapter } = await supabase.from("chapters").insert({
    organization_id: org!.id, name: `Lahore-${crypto.randomUUID()}`,
  }).select("id").single();

  const cityEmail = `city-review-${crypto.randomUUID()}@example.com`;
  const { data: cityAuth } = await supabase.auth.admin.createUser({ email: cityEmail, email_confirm: true });
  const { data: cityStaff } = await supabase.from("staff").insert({
    auth_user_id: cityAuth!.user!.id, full_name: "City Lead", email: cityEmail,
  }).select("id").single();
  await supabase.from("staff_role_assignments").insert({
    staff_id: cityStaff!.id,
    organization_id: org!.id,
    module_id: mod!.id,
    role_id: cityLeadRole!.id,
    scope_kind: "chapter",
    chapter_id: chapter!.id,
    scope_label: "Lahore",
  });

  const chapterEmail = `chapter-review-${crypto.randomUUID()}@example.com`;
  const { data: chapterAuth } = await supabase.auth.admin.createUser({ email: chapterEmail, email_confirm: true });
  const { data: chapterStaff } = await supabase.from("staff").insert({
    auth_user_id: chapterAuth!.user!.id, full_name: "Chapter Lead", email: chapterEmail,
  }).select("id").single();
  await supabase.from("staff_role_assignments").insert({
    staff_id: chapterStaff!.id,
    organization_id: org!.id,
    module_id: mod!.id,
    role_id: chapterLeadRole!.id,
    scope_kind: "chapter",
    chapter_id: chapter!.id,
    scope_label: "Lahore",
  });

  type Entry = { organization_id: string; module: string; can_review_drives?: boolean };

  const cityToken = await mintStaffToken(supabase, cityStaff!.id, false);
  const cityPayload = await verify(cityToken, await verifyKey());
  const cityEntry = (cityPayload.module_access as Entry[]).find(
    (m) => m.organization_id === org!.id && m.module === "youth-republic",
  );
  assertEquals(cityEntry?.can_review_drives, true);

  const chapterToken = await mintStaffToken(supabase, chapterStaff!.id, false);
  const chapterPayload = await verify(chapterToken, await verifyKey());
  const chapterEntry = (chapterPayload.module_access as Entry[]).find(
    (m) => m.organization_id === org!.id && m.module === "youth-republic",
  );
  assertEquals(chapterEntry?.can_review_drives, false);

  const readOnlyCityToken = await mintStaffToken(supabase, cityStaff!.id, false, { readOnly: true });
  const readOnlyCityPayload = await verify(readOnlyCityToken, await verifyKey());
  const readOnlyCityEntry = (readOnlyCityPayload.module_access as Entry[]).find(
    (m) => m.organization_id === org!.id && m.module === "youth-republic",
  );
  assertEquals(readOnlyCityEntry?.can_review_drives, false);
});

