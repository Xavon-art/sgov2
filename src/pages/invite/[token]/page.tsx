"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "react-router-dom";
import { AuthShell } from "@/components/auth/AuthShell";
import { InviteSetupForm } from "@/components/auth/InviteSetupForm";
import { ButtonLink } from "@/components/ui/Button";
import type { RpcResult } from "@/types/domain";

type Probe = RpcResult & {
  email?: unknown;
  campusName?: unknown;
  organizationName?: unknown;
  universityName?: unknown;
};

/**
 * Step one of the invited flow.
 *
 * The invite is probed through the API so the campus and parent organization can
 * be shown before anyone types a password -- the invitee should be able to see
 * exactly what they are joining.
 */
export default function InvitePage() {
  const { token = "" } = useParams<{ token: string }>();
  const [probe, setProbe] = useState<Probe | null>(null);
  const [checkedToken, setCheckedToken] = useState<string | null>(null);
  const checked = checkedToken === token;

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetch(`/api/invites/probe?token=${encodeURIComponent(token)}`, {
      signal: controller.signal,
    })
      .then((response) => response.json())
      .then((data: Probe) => {
        if (active) {
          setProbe(data);
          setCheckedToken(token);
        }
      })
      .catch(() => {
        if (active) {
          setProbe(null);
          setCheckedToken(token);
        }
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [token]);

  if (!checked) {
    return (
      <AuthShell eyebrow="Invitation" title="Checking your invitation" lede="One moment while we look up this link.">
        <div className="h-10 animate-pulse rounded-lg bg-line" aria-hidden />
      </AuthShell>
    );
  }

  if (!probe?.ok) {
    const already = probe?.reason === "already_registered";

    return (
      <AuthShell
        eyebrow="Invitation"
        title={already ? "This account is already active" : "This link is no longer valid"}
        lede={
          already
            ? "You already finished setting up this account. Sign in with your email and password."
            : "The invitation may have expired or been replaced. Ask the officer who invited you to send a fresh link."
        }
      >
        <div className="flex flex-col gap-3">
          <ButtonLink href="/login" size="lg" className="w-full">
            Go to sign in
          </ButtonLink>
          <ButtonLink href="/" variant="outline" size="md" className="w-full">
            Back to home
          </ButtonLink>
        </div>
      </AuthShell>
    );
  }

  return (
    <div data-tour="invite-setup" className="contents">
      <AuthShell
        eyebrow="You are invited"
        title="Set your password"
        lede="Choose a password to finish activating your SmartGov account."
      >
        <InviteSetupForm
          token={token}
          email={String(probe.email ?? "")}
          campusName={String(probe.campusName ?? "")}
          organizationName={String(probe.organizationName ?? "")}
          universityName={String(probe.universityName ?? "")}
        />

        <p className="mt-6 text-[0.75rem] leading-relaxed text-muted">
          Trouble with this link?{" "}
          <Link href="/" className="font-medium text-ink underline underline-offset-4">
            Contact your student government
          </Link>{" "}
          and ask them to resend your invitation.
        </p>
      </AuthShell>
    </div>
  );
}
