import test from "node:test";
import assert from "node:assert/strict";
import { resolveNotificationHref } from "../src/lib/notification-links.ts";

test("maps legacy USG event links to the portal route", () => {
  assert.equal(resolveNotificationHref("/usg/events?event=abc"), "/app/events?event=abc");
});

test("maps legacy LSG request links to submissions", () => {
  assert.equal(
    resolveNotificationHref("/lsg/request?tab=tasks&task=x"),
    "/app/submissions?tab=tasks&task=x",
  );
});

test("maps message links to inbox and preserves query parameters", () => {
  assert.equal(resolveNotificationHref("/usg/messages?c=1&m=2"), "/app/inbox?c=1&m=2");
});

test("falls back to overview for empty or unknown links", () => {
  assert.equal(resolveNotificationHref(null), "/app/overview");
  assert.equal(resolveNotificationHref(""), "/app/overview");
  assert.equal(resolveNotificationHref("/unknown/page"), "/app/overview");
});
