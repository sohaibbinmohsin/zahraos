import { describe, expect, it } from "vitest";
import { selectedRolesAskForYouthRepublicId } from "./youthRepublicMemberLink";

describe("selectedRolesAskForYouthRepublicId", () => {
  it("asks only when a selected role is a Youth Republic role", () => {
    const youthRepublic = ["super-admin", "city-lead"];
    expect(selectedRolesAskForYouthRepublicId([{ roleId: "city-lead" }], youthRepublic)).toBe(true);
    expect(selectedRolesAskForYouthRepublicId([{ roleId: "super-admin" }], youthRepublic)).toBe(true);
    expect(selectedRolesAskForYouthRepublicId([{ roleId: "other-module" }], youthRepublic)).toBe(false);
    expect(selectedRolesAskForYouthRepublicId([{ roleId: "" }], youthRepublic)).toBe(false);
    expect(selectedRolesAskForYouthRepublicId([], youthRepublic)).toBe(false);
  });
});
