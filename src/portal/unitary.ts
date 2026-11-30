export type UnitarySessionShape = {
  accountKind?: string | null;
  governanceModel?: string | null;
};

/** A unitary workspace has one council tier; the account kind may also mark it. */
export function isUnitarySession(session: UnitarySessionShape): boolean {
  return session.governanceModel === "unitary" || session.accountKind === "central";
}
