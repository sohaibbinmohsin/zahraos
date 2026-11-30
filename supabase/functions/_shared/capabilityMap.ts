export type CapabilityKey = "drive" | "publish" | "triage" | "hours" | "team";
export type CapabilityLevel = "granted" | "read_only" | "restricted";
export type CapabilityGrid = Record<CapabilityKey, CapabilityLevel>;

export const CAPABILITY_KEYS: CapabilityKey[] = ["drive", "publish", "triage", "hours", "team"];

const RULES: Record<CapabilityKey, { granted: string[]; read_only: string[] }> = {
  // Drive granted includes read. The Next.js role editor already does this
  // (lib/capabilityMap.ts). This map is what create-custom-role stores, and
  // a write-only row is what made view-as drop the Drives page.
  drive:   { granted: ["opportunities:write", "opportunities:read"], read_only: ["opportunities:read"] },
  publish: { granted: ["noticeboard:write"],                      read_only: [] },
  triage:  { granted: ["applications:update", "applications:read"], read_only: ["applications:read"] },
  hours:   { granted: ["hours:update", "hours:read"],             read_only: ["hours:read"] },
  team:    { granted: ["team:write"],                             read_only: [] },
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
    // A write/update key is enough for "granted". Requiring the read sibling
    // would show Drive as restricted on a Chapter Lead row that only has
    // opportunities:write, and saving that grid would delete the write.
    const mutations = RULES[cap].granted.filter((k) => !k.endsWith(":read"));
    if (mutations.length > 0 && mutations.every(has)) grid[cap] = "granted";
    else if (RULES[cap].granted.length > 0 && RULES[cap].granted.every(has)) grid[cap] = "granted";
    else if (RULES[cap].read_only.length > 0 && RULES[cap].read_only.every(has)) grid[cap] = "read_only";
    else grid[cap] = "restricted";
  }
  return grid;
}
