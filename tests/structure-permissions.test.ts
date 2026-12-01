import test from "node:test";
import assert from "node:assert/strict";
import {
  canListStructure,
  canReadStructure,
  canWriteStructure,
  isUsgSideAccount,
} from "../server/routes.compat.ts";

const lsg = { id: "acc-lsg", unitId: "unit-1", accountKind: "lsg", isUnitAccount: true };
const otherLsg = { id: "acc-lsg-2", unitId: "unit-1", accountKind: "lsg", isUnitAccount: true };
const usg = { id: "acc-usg", unitId: null, accountKind: "usg", isUnitAccount: false };
const lsgRole = { side: "lsg", unitId: "unit-1" };
const usgRole = { side: "usg", unitId: null };

const usgRow = {
  id: "s-usg",
  unit_id: "root-usg",
  author_kind: "usg",
  status: "approved",
  created_by: "acc-usg",
  updated_at: "",
  unit_type: "usg",
};
const ownLsgRow = {
  id: "s-own",
  unit_id: "unit-1",
  author_kind: "lsg",
  status: "draft",
  created_by: "acc-lsg",
  updated_at: "",
  unit_type: "lsg",
};
const otherLsgRow = { ...ownLsgRow, id: "s-other", created_by: "acc-lsg-2" };

test("role side is derived from the workspace, not raw account kind alone", () => {
  assert.equal(isUsgSideAccount(usg, usgRole), true);
  assert.equal(isUsgSideAccount(lsg, lsgRole), false);
});

test("LSG can read any approved structure including USG official chart", () => {
  assert.equal(canReadStructure(lsg, lsgRole, usgRow), true);
  assert.equal(canWriteStructure(lsg, lsgRole, usgRow), false);
  assert.equal(canListStructure(lsg, lsgRole, usgRow), true);
});

test("LSG can read and write only their own chart", () => {
  assert.equal(canReadStructure(lsg, lsgRole, ownLsgRow), true);
  assert.equal(canWriteStructure(lsg, lsgRole, ownLsgRow), true);
  assert.equal(canReadStructure(lsg, lsgRole, otherLsgRow), false);
  assert.equal(canWriteStructure(lsg, lsgRole, otherLsgRow), false);
  assert.equal(canListStructure(lsg, lsgRole, otherLsgRow), false);
  assert.equal(canWriteStructure(otherLsg, lsgRole, ownLsgRow), false);
});

test("USG can manage the USG chart but cannot edit an LSG chart", () => {
  assert.equal(canWriteStructure(usg, usgRole, usgRow), true);
  assert.equal(canReadStructure(usg, usgRole, otherLsgRow), true);
  assert.equal(canWriteStructure(usg, usgRole, otherLsgRow), false);
});
