import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeSessionSkew } from "./browserClient";

function sessionJson(iat: number, expiresAt: number) {
  const exp = iat + 3600;
  const header = btoa(JSON.stringify({ alg: "none", typ: "JWT" }));
  const payload = btoa(JSON.stringify({ iat, exp }));
  return JSON.stringify({
    access_token: `${header}.${payload}.sig`,
    expires_at: expiresAt,
    refresh_token: "refresh-token",
  });
}

describe("normalizeSessionSkew", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps the real expires_at after the access token is older than 30 seconds", () => {
    const iat = 1_700_000_000;
    const expiresAt = iat + 3600;
    vi.spyOn(Date, "now").mockReturnValue((iat + 31) * 1000);

    const parsed = JSON.parse(normalizeSessionSkew(sessionJson(iat, expiresAt))!);

    expect(parsed.expires_at).toBe(expiresAt);
  });

  it("keeps the real expires_at 45 minutes into the hour so the client can still refresh", () => {
    const iat = 1_700_000_000;
    const expiresAt = iat + 3600;
    vi.spyOn(Date, "now").mockReturnValue((iat + 45 * 60) * 1000);

    const parsed = JSON.parse(normalizeSessionSkew(sessionJson(iat, expiresAt))!);

    expect(parsed.expires_at).toBe(expiresAt);
  });

  it("does not stretch a session whose expires_at was already saved on the device clock", () => {
    const iat = 1_700_000_000;
    const expiresAt = iat + 3600 + 7_200;
    vi.spyOn(Date, "now").mockReturnValue((iat + 10 * 60) * 1000);

    const parsed = JSON.parse(normalizeSessionSkew(sessionJson(iat, expiresAt))!);

    expect(parsed.expires_at).toBe(expiresAt);
  });

  it("returns empty and unparseable values unchanged", () => {
    expect(normalizeSessionSkew(null)).toBeNull();
    expect(normalizeSessionSkew("")).toBe("");
    expect(normalizeSessionSkew("not-json")).toBe("not-json");
  });
});
