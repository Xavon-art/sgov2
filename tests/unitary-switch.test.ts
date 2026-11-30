import test from "node:test";
import assert from "node:assert/strict";
import { isUnitarySession } from "../src/portal/unitary.ts";

test("central account on a unitary workspace uses the unitary dashboard", () => {
  assert.equal(isUnitarySession({ accountKind: "central", governanceModel: "unitary" }), true);
});

test("USG account on a federated workspace keeps the federated dashboard", () => {
  assert.equal(isUnitarySession({ accountKind: "usg", governanceModel: "federated" }), false);
});

test("governance model alone can select the unitary dashboard", () => {
  assert.equal(isUnitarySession({ accountKind: "usg", governanceModel: "unitary" }), true);
});

test("unknown sessions do not select the unitary dashboard", () => {
  assert.equal(isUnitarySession({}), false);
});
