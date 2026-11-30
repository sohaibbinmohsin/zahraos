import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_YOUTH_REPUBLIC_URL, youthRepublicDriveUrl } from "./youthRepublicPublicUrl";

describe("youthRepublicDriveUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("builds the public /opportunities/:id path on the default Youth Republic origin", () => {
    vi.stubEnv("NEXT_PUBLIC_YOUTH_REPUBLIC_URL", "");
    expect(youthRepublicDriveUrl("opp-1")).toBe(`${DEFAULT_YOUTH_REPUBLIC_URL}/opportunities/opp-1`);
  });

  it("uses NEXT_PUBLIC_YOUTH_REPUBLIC_URL and drops a trailing slash", () => {
    vi.stubEnv("NEXT_PUBLIC_YOUTH_REPUBLIC_URL", "https://yr.example.com/");
    expect(youthRepublicDriveUrl("drive-9")).toBe("https://yr.example.com/opportunities/drive-9");
  });

  it("ignores a blank env value and keeps the default origin", () => {
    vi.stubEnv("NEXT_PUBLIC_YOUTH_REPUBLIC_URL", "   ");
    expect(youthRepublicDriveUrl("opp-2")).toBe(`${DEFAULT_YOUTH_REPUBLIC_URL}/opportunities/opp-2`);
  });
});
