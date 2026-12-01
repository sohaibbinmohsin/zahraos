import { describe, expect, it } from "vitest";
import { IDLE_SIGN_OUT_MS, idleSignOutDue } from "./idleSignOut";

describe("idleSignOutDue", () => {
  const start = 1_700_000_000_000;

  it("uses a one-hour idle limit", () => {
    expect(IDLE_SIGN_OUT_MS).toBe(60 * 60 * 1000);
  });

  it("stays signed in through 59 minutes without input", () => {
    expect(idleSignOutDue(start, start + 59 * 60 * 1000)).toBe(false);
  });

  it("is due at one hour and after", () => {
    expect(idleSignOutDue(start, start + IDLE_SIGN_OUT_MS)).toBe(true);
    expect(idleSignOutDue(start, start + 90 * 60 * 1000)).toBe(true);
  });

  it("does not sign out before a session has recorded activity", () => {
    expect(idleSignOutDue(0, start + IDLE_SIGN_OUT_MS)).toBe(false);
  });
});
