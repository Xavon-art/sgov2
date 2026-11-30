import test from "node:test";
import assert from "node:assert/strict";
import { esc, passwordChangeEmail, passwordResetEmail } from "../src/lib/mail/templates.ts";

test("password change email includes a working button and text fallback", () => {
  const url = "https://sgov2.vercel.app/login?mode=change-password&email=a%40b.com&code=123456";
  const mail = passwordChangeEmail({ to: "a@b.com", code: "123456", minutes: 15, url });

  assert.equal(mail.to, "a@b.com");
  assert.match(mail.subject, /password/i);
  assert.ok(
    mail.html.includes(`href="${esc(url)}"`),
    "button href must match the escaped supplied URL",
  );
  assert.ok(mail.html.includes("Password change"), "heading must say Password change");
  assert.ok(mail.html.includes("123456"), "code panel must include the code");
  assert.ok(mail.text.includes(url), "plain text fallback must include the URL");
});

test("email helper escapes interpolated markup", () => {
  assert.equal(esc("<script>"), "&lt;script&gt;");
});

test("forgot-password email includes a reset button", () => {
  const url = "https://sgov2.vercel.app/login?mode=reset&email=a%40b.com&code=654321";
  const mail = passwordResetEmail({ to: "a@b.com", code: "654321", minutes: 15, url });
  assert.ok(mail.html.includes(`href="${esc(url)}"`), "reset button must link to the prefilled form");
  assert.ok(mail.text.includes(url), "plain text fallback must include the URL");
});
