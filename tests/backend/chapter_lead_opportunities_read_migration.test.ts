import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

describe("0023 chapter lead opportunities:read backfill", () => {
  const sql = readFileSync(
    path.join(process.cwd(), "supabase/migrations/0023_chapter_lead_opportunities_read.sql"),
    "utf8",
  );

  it("attaches opportunities:read to roles that can already mutate drives", () => {
    expect(sql).toContain("insert into role_permissions (role_id, permission_id)");
    expect(sql).toContain("p_read.resource = p_mutate.resource");
    expect(sql).toContain("p_read.action = 'read'");
    expect(sql).toContain("p_mutate.resource = 'opportunities'");
    expect(sql).toContain("'write', 'update', 'delete'");
    expect(sql).toContain("on conflict (role_id, permission_id) do nothing");
  });

  it("does not remove opportunities:write", () => {
    expect(sql).not.toMatch(/delete\s+from\s+role_permissions/i);
    expect(sql).not.toMatch(/action\s*=\s*'write'\s*\)/i);
  });
});
