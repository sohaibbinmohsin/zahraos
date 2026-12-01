/** Sign out after an hour with no pointer, key, or in-app navigation. */
export const IDLE_SIGN_OUT_MS = 60 * 60 * 1000;

/** DOM events that count as someone using the account. Navigation is separate. */
export const IDLE_ACTIVITY_EVENTS = ["pointerdown", "pointermove", "keydown"] as const;

export function idleSignOutDue(
  lastActivityMs: number,
  nowMs: number,
  idleMs: number = IDLE_SIGN_OUT_MS,
): boolean {
  if (lastActivityMs <= 0) return false;
  return nowMs - lastActivityMs >= idleMs;
}
