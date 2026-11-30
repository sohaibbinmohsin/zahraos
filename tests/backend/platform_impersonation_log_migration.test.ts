import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

describe("0022 platform impersonation log migration", () => {
  const sql = readFileSync(
    path.join(process.cwd(), "supabase/migrations/0022_platform_impersonation_log.sql"),
    "utf8",
  );

  it("records who, whom, when, why, and the client, without a password column", () => {
    const table = sql.slice(sql.indexOf("create table"), sql.indexOf(");"));
    expect(table).toContain("actor_staff_id");
    expect(table).toContain("target_staff_id");
    expect(table).toContain("reason");
    expect(table).toContain("started_at");
    expect(table).toContain("ended_at");
    expect(table).toContain("expires_at");
    expect(table).toContain("ip");
    expect(table).toContain("user_agent");
    expect(table).not.toMatch(/password/i);
    expect(table).not.toContain("organization_id");
  });

  it("is its own table because admin_audit_log requires organization_id", () => {
    expect(sql).toContain("create table platform_impersonation_log");
    expect(sql).not.toMatch(/insert into admin_audit_log/i);
    expect(sql).toContain("is_platform_owner()");
    expect(sql).toContain("has_active_impersonation()");
  });

  it("blocks direct inquiry and logo writes during an open view-as session", () => {
    expect(sql).toContain("and not has_active_impersonation()");
    expect(sql).toContain("partner_inquiries_update");
    expect(sql).toContain("org admins write their org logo");
  });
});
