export function selectedRolesAskForYouthRepublicId(
  rows: readonly { roleId: string }[],
  youthRepublicRoleIds: readonly string[],
): boolean {
  const known = new Set(youthRepublicRoleIds);
  return rows.some((row) => row.roleId !== "" && known.has(row.roleId));
}
