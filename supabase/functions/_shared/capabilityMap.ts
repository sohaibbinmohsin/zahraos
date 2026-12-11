export type CapabilityKey = "drive" | "publish" | "triage" | "hours" | "identity_verification" | "team";
export type CapabilityLevel = "granted" | "read_only" | "restricted";
export type CapabilityGrid = Partial<Record<CapabilityKey, CapabilityLevel>>;

export const CAPABILITY_KEYS: CapabilityKey[] = ["drive", "publish", "triage", "hours", "identity_verification", "team"];

const RULES: Record<CapabilityKey, { granted: string[]; read_only: string[] }> = {
  // Drive granted includes update and read so custom roles can edit drives they
  // create and view-as retains the Drives page.
  drive:                 { granted: ["opportunities:write", "opportunities:update", "opportunities:read"], read_only: ["opportunities:read"] },
  publish:               { granted: ["noticeboard:write"],                                                 read_only: [] },
  triage:                { granted: ["applications:update", "applications:read"],                          read_only: ["applications:read"] },
  hours:                 { granted: ["hours:update", "hours:write", "hours:read"],                         read_only: ["hours:read"] },
  identity_verification: { granted: ["identity:verify_physical"],                                          read_only: [] },
  team:                  { granted: ["team:write"],                                                        read_only: [] },
};

export function gridToPermissionKeys(grid: CapabilityGrid): string[] {
  const keys = new Set<string>();
  for (const cap of CAPABILITY_KEYS) {
    const level = grid[cap];
    if (level === "granted") RULES[cap].granted.forEach((k) => keys.add(k));
    else if (level === "read_only") RULES[cap].read_only.forEach((k) => keys.add(k));
  }
  return [...keys].sort();
}

export function permissionKeysToGrid(keys: string[]): CapabilityGrid {
  const has = (k: string) => keys.includes(k);
  const grid = {} as CapabilityGrid;
  for (const cap of CAPABILITY_KEYS) {
    // Any write/update key is enough for "granted" so a legacy row with only
    // opportunities:write (or only hours:update) is not downgraded to restricted.
    const mutations = RULES[cap].granted.filter((k) => !k.endsWith(":read"));
    if (mutations.length > 0 && mutations.some(has)) grid[cap] = "granted";
    else if (RULES[cap].granted.length > 0 && RULES[cap].granted.every(has)) grid[cap] = "granted";
    else if (RULES[cap].read_only.length > 0 && RULES[cap].read_only.every(has)) grid[cap] = "read_only";
    else grid[cap] = "restricted";
  }
  return grid;
}
