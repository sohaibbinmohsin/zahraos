import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { signStaffJwt } from "./staffJwt.ts";
import { rejectImpersonatedWrite } from "./impersonationGuard.ts";

type Row = Record<string, unknown>;

function createFake(logs: Row[]) {
  const state = { logs: [...logs] };
  function from() {
    return {
      select() {
        const filters: Array<(row: Row) => boolean> = [];
        const chain = {
          eq(col: string, val: unknown) {
            filters.push((row) => row[col] === val);
            return chain;
          },
          is(col: string, val: unknown) {
            filters.push((row) => (val === null ? row[col] == null : row[col] === val));
            return chain;
          },
          gt(col: string, val: unknown) {
            filters.push((row) => String(row[col]) > String(val));
            return chain;
          },
          limit() {
            return chain;
          },
          then(resolve: (value: { data: Row[]; error: null }) => unknown, reject?: (reason: unknown) => unknown) {
            const data = state.logs.filter((row) => filters.every((fn) => fn(row)));
            return Promise.resolve({ data, error: null as null }).then(resolve, reject);
          },
        };
        return chain;
      },
    };
  }
  return { from };
}

function request(headers: Record<string, string> = {}) {
  return new Request("https://example.com/fn", { method: "POST", headers });
}

Deno.test("rejectImpersonatedWrite allows a normal caller with no open view-as row", async () => {
  const supabase = createFake([]);
  await rejectImpersonatedWrite(supabase as never, "owner-1", request({ Authorization: "Bearer supabase-access-token" }));
});

Deno.test("rejectImpersonatedWrite blocks while a log row is open, even with no impersonation header", async () => {
  const supabase = createFake([{
    id: "log-1",
    actor_staff_id: "owner-1",
    ended_at: null,
    expires_at: "2999-01-01T00:00:00.000Z",
  }]);
  await assertRejects(
    () => rejectImpersonatedWrite(supabase as never, "owner-1", request({ Authorization: "Bearer supabase-access-token" })),
    Error,
    "writes_blocked",
  );
});

Deno.test("rejectImpersonatedWrite allows a row that has already expired", async () => {
  const supabase = createFake([{
    id: "log-1",
    actor_staff_id: "owner-1",
    ended_at: null,
    expires_at: "2000-01-01T00:00:00.000Z",
  }]);
  await rejectImpersonatedWrite(supabase as never, "owner-1", request());
});

Deno.test("rejectImpersonatedWrite blocks a signed staff token that carries writes_blocked", async () => {
  Deno.env.set("STAFF_JWT_SECRET", "test-shared-secret-32-characters!");
  const token = await signStaffJwt({
    exp: Math.floor(Date.now() / 1000) + 60,
    actor_type: "impersonation",
    writes_blocked: true,
    staff_id: "staff-2",
  });
  const supabase = createFake([]);
  await assertRejects(
    () => rejectImpersonatedWrite(supabase as never, "owner-1", request({ "x-zahra-impersonation": token })),
    Error,
    "writes_blocked",
  );
  assertEquals(supabase.from, supabase.from);
});
