import test from "node:test";
import assert from "node:assert/strict";
import { buildTourSteps } from "../src/portal/tour/steps.ts";

test("USG overview tour highlights budget and events", () => {
  const anchors = buildTourSteps("usg", "/app/overview").map((step) => step.anchor);
  assert.ok(anchors.includes("overview-budget"));
  assert.ok(anchors.includes("overview-events"));
});

test("LSG overview tour uses LSG copy and no USG approval anchor", () => {
  const steps = buildTourSteps("lsg", "/app/overview");
  assert.ok(steps.some((step) => /council/i.test(step.body)));
  assert.ok(!steps.some((step) => /approve.*LSG/i.test(step.body)));
  assert.ok(!steps.map((step) => step.anchor).includes("usg-approvals"));
});

test("central overview tour has no council scorecard anchor", () => {
  const anchors = buildTourSteps("central", "/app/overview").map((step) => step.anchor);
  assert.ok(!anchors.includes("lsg-council"));
});

test("landing tour includes the governance section", () => {
  const anchors = buildTourSteps("usg", "/").map((step) => step.anchor);
  assert.ok(anchors.includes("landing-governance"));
});

test("unmapped dashboard pages still get a page-aware step", () => {
  const steps = buildTourSteps("lsg", "/app/inbox");
  assert.equal(steps[0]?.anchor, "page-content");
  assert.match(steps[0]?.body ?? "", /Messages/);
});

test("USG profile tour includes credential step; LSG profile tour does not", () => {
  const usg = buildTourSteps("usg", "/app/profile").map((step) => step.anchor);
  const lsg = buildTourSteps("lsg", "/app/profile").map((step) => step.anchor);
  assert.ok(usg.includes("profile-credentials"));
  assert.ok(!lsg.includes("profile-credentials"));
});

test("central event tour uses the unitary creation form, not an approval queue", () => {
  const steps = buildTourSteps("central", "/app/events");
  const anchors = steps.map((step) => step.anchor);
  assert.ok(anchors.includes("unitary-events-form"));
  assert.ok(!anchors.includes("events-proposals"));
  assert.ok(!steps.some((step) => /LSG/i.test(step.body)));
});

test("LSG budget and event tours do not claim approval powers", () => {
  const bodies = [
    ...buildTourSteps("lsg", "/app/budget"),
    ...buildTourSteps("lsg", "/app/events"),
  ].map((step) => step.body);
  assert.ok(bodies.some((body) => /Only the university office/.test(body)));
  assert.ok(!bodies.some((body) => /^Review line-item requests, approve/i.test(body)));
  assert.ok(!bodies.some((body) => /Open a proposal to approve/i.test(body)));
});

test("creation flow has a guide for progress and the current step", () => {
  const anchors = buildTourSteps("usg", "/create/account").map((step) => step.anchor);
  assert.deepEqual(anchors, ["flow-progress", "flow-main"]);
});

test("auth, activation, and public survey screens have their own guide", () => {
  assert.equal(buildTourSteps("usg", "/login")[0]?.anchor, "auth-shell");
  assert.equal(buildTourSteps("usg", "/invite/token")[0]?.anchor, "auth-shell");
  assert.equal(buildTourSteps("usg", "/activate/complete")[0]?.anchor, "auth-shell");
  assert.equal(buildTourSteps("usg", "/survey/42")[0]?.anchor, "survey-shell");
});
