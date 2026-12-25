/**
 * Outbound mail through Gmail SMTP.
 *
 * Node-only transport (nodemailer + fs) is lazy-loaded so Cloudflare/edge
 * bundles can import this module without crashing; sending will fail clearly
 * if SMTP is unavailable in that runtime.
 */

let transporter: any = null;
export const MARK_CID = "smartgov-mark";

function mailUser(): string | undefined {
  return process.env.GMAIL_USER || process.env.SMTP_USER;
}

function mailPassword(): string | undefined {
  return process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASS;
}

export function isMailConfigured(): boolean {
  return Boolean(mailUser() && mailPassword());
}

import { requestOrigin } from "next/headers";

export function siteUrl(): string {
  // Prefer the host that served this request so emailed links always point at
  // the live deployment (Cloudflare Pages), never a stale or paused host that
  // happens to still be configured in NEXT_PUBLIC_SITE_URL.
  const origin = requestOrigin();
  if (origin) return origin;
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}

async function getTransporter(): Promise<any> {
  if (transporter) return transporter;
  const user = mailUser();
  const pass = mailPassword();
  if (!user || !pass) {
    throw new Error("GMAIL_USER / GMAIL_APP_PASSWORD are not set. Add them to .env.local.");
  }
  const nodemailer = await import("nodemailer");
  const createTransport = (nodemailer as any).default?.createTransport ?? (nodemailer as any).createTransport;
  transporter = createTransport({
    host: process.env.SMTP_HOST ?? "smtp.gmail.com",
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: { user, pass },
  });
  return transporter;
}

async function markAttachment() {
  const [{ readFile }, pathMod] = await Promise.all([import("node:fs/promises"), import("node:path")]);
  const path = (pathMod as any).default ?? pathMod;
  const file = path.join(process.cwd(), "public", "email-mark.png");
  const content = await readFile(file);
  return {
    filename: "smartgov-mark.png",
    content,
    cid: MARK_CID,
    contentDisposition: "inline" as const,
  };
}

export type BrandedMail = { to: string; subject: string; html: string; text: string; };
export type QueuedEmail = { id: string; to_address: string; subject: string; html: string | null; text_body: string | null; };

export async function sendBranded(message: BrandedMail): Promise<void> {
  const t = await getTransporter();
  const fromName = process.env.MAIL_FROM_NAME ?? process.env.SMTP_FROM_NAME ?? "SmartGov";
  const fromEmail = process.env.SMTP_FROM_EMAIL ?? (mailUser() as string);
  const attachment = await markAttachment().catch(() => null);
  await t.sendMail({
    from: { name: fromName, address: fromEmail },
    to: message.to,
    subject: message.subject,
    html: message.html,
    text: message.text,
    attachments: attachment ? [attachment] : [],
  });
}

export async function drainPendingEmails(
  limit = 25,
  passes = 4,
): Promise<{ sent: number; failed: number }> {
  const { callRpc } = await import("@/lib/auth/rpc");
  let sent = 0;
  let failed = 0;
  for (let pass = 0; pass < passes; pass += 1) {
    const pending = await callRpc<{ ok: boolean; emails?: QueuedEmail[] }>("list_pending_emails", { p_limit: limit });
    if (!pending.ok || !Array.isArray(pending.emails) || pending.emails.length === 0) break;
    for (const email of pending.emails) {
      try {
        await sendBranded({ to: email.to_address, subject: email.subject, html: email.html ?? "", text: email.text_body ?? "" });
        await callRpc("mark_email_sent", { p_id: email.id, p_error: null });
        sent += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await callRpc("mark_email_sent", { p_id: email.id, p_error: message }).catch(() => null);
        failed += 1;
      }
    }
  }
  return { sent, failed };
}
