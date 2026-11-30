import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { endImpersonation } from "../end-impersonation/handler.ts";
import { startImpersonation } from "./handler.ts";

type Row = Record<string, unknown>;

function createFake(staff: Row[], logs: Row[] = []) {
  const state = { staff, logs: [...logs] };
  const ops: string[] = [];

  function filtersOf() {
    const filters: Array<(row: Row) => boolean> = [];
    return {
      filters,
      eq(col: string, val: unknown) {
        filters.push((row) => row[col] === val);
        return this;
      },
      is(col: string, val: unknown) {
        filters.push((row) => (val === null ? row[col] == null : row[col] === val));
        return this;
      },
      gt(col: string, val: unknown) {
        filters.push((row) => String(row[col]) > String(val));
        return this;
      },
    };
  }

  function from(table: string) {
    const rows = () => (table === "staff" ? state.staff : state.logs);
    return {
      select() {
        const spec = filtersOf();
        const matched = () => rows().filter((row) => spec.filters.every((fn) => fn(row)));
        const chain = {
          eq: spec.eq,
          is: spec.is,
          gt: spec.gt,
          limit() {
            return chain;
          },
          single: () => {
            const found = matched();
            return Promise.resolve(found.length === 1
              ? { data: found[0], error: null }
              : { data: null, error: { message: "not found" } });
          },
          then(resolve: (value: { data: Row[]; error: null }) => unknown, reject?: (reason: unknown) => unknown) {
            return Promise.resolve({ data: matched(), error: null as null }).then(resolve, reject);
          },
        };
        return chain;
      },
      insert(row: Row) {
        ops.push(`insert:${table}`);
        const stored = { id: crypto.randomUUID(), ended_at: null, ...row };
        if (table === "platform_impersonation_log") state.logs.push(stored);
        return {
          select() {
            return { single: () => Promise.resolve({ data: stored, error: null }) };
          },
        };
      },
      update(patch: Row) {
        ops.push(`update:${table}:${Object.keys(patch).sort().join(",")}`);
        const spec = filtersOf();
        const chain = {
          eq: spec.eq,
          is: spec.is,
          then(resolve: (value: { data: Row[]; error: null }) => unknown, reject?: (reason: unknown) => unknown) {
            const found = rows().filter((row) => spec.filters.every((fn) => fn(row)));
            for (const row of found) Object.assign(row, patch);
            return Promise.resolve({ data: found, error: null as null }).then(resolve, reject);
          },
        };
        return chain;
      },
    };
  }

  return { client: { from }, logs: state.logs, ops };
}

const owner = { staffId: "owner-1", platformOwner: true };
const target = {
  id: "staff-2",
  full_name: "Amina Malik",
  email: "amina@example.com",
  platform_owner: false,
  status: "active",
  expires_at: null,
};
const meta = { ip: "203.0.113.8", userAgent: "TestBrowser" };
const now = new Date("2026-11-30T12:00:00.000Z");

Deno.test("startImpersonation rejects anyone who is not the platform owner", async () => {
  const fake = createFake([target]);
  const mint = () => {
    throw new Error("mint should not run");
  };
  await assertRejects(
    () => startImpersonation(fake.client as never, { staffId: "admin-1", platformOwner: false }, {
      targetStaffId: "staff-2",
      reason: "checking a report",
    }, meta, { mint, now: () => now }),
    Error,
    "forbidden",
  );
  assertEquals(fake.ops, []);
});

Deno.test("startImpersonation requires a reason before it writes a log row", async () => {
  const fake = createFake([target]);
  await assertRejects(
    () => startImpersonation(fake.client as never, owner, { targetStaffId: "staff-2", reason: "   " }, meta, { now: () => now }),
    Error,
    "reason_required",
  );
  assertEquals(fake.logs.length, 0);
});

Deno.test("startImpersonation rejects a ttl past the 30 minute hard expiry", async () => {
  const fake = createFake([target]);
  await assertRejects(
    () => startImpersonation(fake.client as never, owner, {
      targetStaffId: "staff-2",
      reason: "too long",
      ttlSeconds: 30 * 60 + 1,
    }, meta, { now: () => now }),
    Error,
    "ttl_exceeds_hard_expiry",
  );
  assertEquals(fake.logs.length, 0);
});

Deno.test("startImpersonation writes the log row before minting a read-only token", async () => {
  const fake = createFake([target]);
  let mintedAfterLog = false;
  const mint = (_supabase: unknown, staffId: string, platformOwner: boolean, options: Record<string, unknown>) => {
    mintedAfterLog = fake.logs.length === 1 && fake.ops.includes("insert:platform_impersonation_log");
    assertEquals(staffId, "staff-2");
    assertEquals(platformOwner, false);
    assertEquals(options.ttlSeconds, 30 * 60);
    assertEquals(options.actorType, "impersonation");
    assertEquals(options.readOnly, true);
    const extra = options.extraClaims as Record<string, unknown>;
    assertEquals(extra.writes_blocked, true);
    assertEquals(extra.impersonating, true);
    assertEquals(extra.impersonator_staff_id, "owner-1");
    assertEquals(extra.impersonation_expires_at, "2026-11-30T12:30:00.000Z");
    assertEquals("password" in extra, false);
    return Promise.resolve("signed.view.token");
  };

  const result = await startImpersonation(fake.client as never, owner, {
    targetStaffId: "staff-2",
    reason: "  hours queue looks wrong  ",
  }, meta, { mint: mint as never, now: () => now });

  assertEquals(mintedAfterLog, true);
  assertEquals(fake.ops[0], "update:platform_impersonation_log:ended_at");
  assertEquals(fake.ops[1], "insert:platform_impersonation_log");
  assertEquals(fake.logs[0], {
    id: fake.logs[0].id,
    ended_at: null,
    actor_staff_id: "owner-1",
    target_staff_id: "staff-2",
    reason: "hours queue looks wrong",
    started_at: "2026-11-30T12:00:00.000Z",
    expires_at: "2026-11-30T12:30:00.000Z",
    ip: "203.0.113.8",
    user_agent: "TestBrowser",
  });
  assertEquals(result.token, "signed.view.token");
  assertEquals(result.impersonationId, fake.logs[0].id);
  assertEquals("password" in result, false);
  assertEquals(result.target.fullName, "Amina Malik");
});

Deno.test("startImpersonation closes the log row when minting fails and never returns a token", async () => {
  const fake = createFake([target]);
  await assertRejects(
    () => startImpersonation(fake.client as never, owner, {
      targetStaffId: "staff-2",
      reason: "will fail",
    }, meta, {
      mint: () => Promise.reject(new Error("mint_failed")),
      now: () => now,
    }),
    Error,
    "mint_failed",
  );
  assertEquals(fake.logs.length, 1);
  assertEquals(typeof fake.logs[0].ended_at, "string");
});

Deno.test("endImpersonation stamps ended_at for the owner's own row", async () => {
  const fake = createFake([], [{
    id: "log-1",
    actor_staff_id: "owner-1",
    target_staff_id: "staff-2",
    ended_at: null,
  }]);
  const ended = new Date("2026-11-30T12:10:00.000Z");
  const result = await endImpersonation(fake.client as never, owner, { impersonationId: "log-1" }, { now: () => ended });
  assertEquals(result, { ended: true, impersonationId: "log-1", endedAt: "2026-11-30T12:10:00.000Z" });
  assertEquals(fake.logs[0].ended_at, "2026-11-30T12:10:00.000Z");
  assertEquals(fake.ops, ["update:platform_impersonation_log:ended_at"]);
});

Deno.test("endImpersonation rejects a non-owner and a row started by someone else", async () => {
  const fake = createFake([], [{
    id: "log-1",
    actor_staff_id: "owner-1",
    ended_at: null,
  }]);
  await assertRejects(
    () => endImpersonation(fake.client as never, { staffId: "admin-1", platformOwner: false }, { impersonationId: "log-1" }),
    Error,
    "forbidden",
  );
  await assertRejects(
    () => endImpersonation(fake.client as never, { staffId: "owner-2", platformOwner: true }, { impersonationId: "log-1" }),
    Error,
    "forbidden",
  );
  assertEquals(fake.logs[0].ended_at, null);
});
