"use client";

import { useMemo, useState } from "react";
import { StepShell } from "@/components/create/StepShell";
import { TextField } from "@/components/ui/Field";
import {
  IconBuilding,
  IconCheck,
  IconLayers,
  IconLock,
  IconMail,
  IconPyramid,
  IconUser,
} from "@/components/ui/Icons";
import {
  ROLE_HINTS,
  ROLE_LABELS,
  rolesForModel,
  useOrgDraft,
  type MemberRole,
} from "@/lib/store";
import { pick, useStepForm } from "@/lib/useStepForm";
import { useStepGuard } from "@/lib/useStepGuard";
import { cn } from "@/lib/utils";

const ALL_ROLES: MemberRole[] = [
  "usg_officer",
  "lsg_officer",
  "council_officer",
  "advisor",
];

const ROLE_ICON: Record<MemberRole, React.ReactNode> = {
  usg_officer: <IconBuilding className="h-4 w-4" />,
  lsg_officer: <IconLayers className="h-4 w-4" />,
  council_officer: <IconPyramid className="h-4 w-4" />,
  advisor: <IconUser className="h-4 w-4" />,
};

function strength(pw: string) {
  if (!pw) return 0;
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
  if (/\d/.test(pw) || /[^\w\s]/.test(pw)) score++;
  return Math.min(score, 4);
}

const STRENGTH_LABEL = ["", "Weak", "Fair", "Good", "Strong"];

export default function AccountPage() {
  useStepGuard("account");
  const draft = useOrgDraft();
  const { patchAccount } = draft;
  const { errors, showErrors, continueStep } = useStepForm(
    "account",
    "/create/institution",
  );
  const [reveal, setReveal] = useState(false);

  const available = useMemo(() => rolesForModel(draft.model), [draft.model]);
  const federated = draft.model === "federated";
  const pw = strength(draft.account.password);
  const account = draft.account;

  return (
    <StepShell
      step="account"
      title="Create your administrator account"
      lede="This account owns the organization. You can invite treasurers, auditors, and council officers once setup is complete."
      errors={showErrors ? errors : []}
      onContinue={continueStep}
    >
      <div className="flex flex-col gap-6">
        <TextField
          data-tour="account-full-name"
          id="fullName"
          label="Full name"
          autoComplete="name"
          placeholder="Juan Dela Cruz"
          icon={<IconUser />}
          value={account.fullName}
          onChange={(e) => patchAccount({ fullName: e.target.value })}
          error={pick(errors, showErrors, "full name")}
        />

        <TextField
          data-tour="account-email"
          id="email"
          label="University email address"
          type="email"
          autoComplete="email"
          placeholder="you@university.edu"
          icon={<IconMail />}
          value={account.email}
          onChange={(e) => patchAccount({ email: e.target.value })}
          error={pick(errors, showErrors, "email")}
          hint="Use your institutional address so your officers can recognise you."
        />

        <div className="grid gap-6 sm:grid-cols-2">
          <TextField
            data-tour="account-password"
            id="password"
            label="Password"
            type={reveal ? "text" : "password"}
            autoComplete="new-password"
            placeholder="At least 8 characters"
            icon={<IconLock />}
            value={account.password}
            onChange={(e) => patchAccount({ password: e.target.value })}
            error={pick(errors, showErrors, "at least 8")}
          />

          <div className="flex flex-col gap-2 sm:pt-8">
            <div className="flex items-center gap-1.5" aria-hidden>
              {[1, 2, 3, 4].map((seg) => (
                <span
                  key={seg}
                  className={cn(
                    "h-1 flex-1 rounded-full transition-colors duration-500",
                    pw >= seg
                      ? seg <= 1
                        ? "bg-[#c07a5f]"
                        : seg === 2
                          ? "bg-brass"
                          : "bg-ink/60"
                      : "bg-line-strong",
                  )}
                />
              ))}
            </div>
            <p className="text-[0.6875rem] text-muted">
              {pw === 0
                ? "Password strength"
                : `Password strength: ${STRENGTH_LABEL[pw]}`}
            </p>
          </div>
        </div>

        <TextField
          data-tour="account-confirm-password"
          id="confirmPassword"
          label="Confirm password"
          type={reveal ? "text" : "password"}
          autoComplete="new-password"
          placeholder="Re-enter your password"
          icon={<IconLock />}
          value={account.confirmPassword}
          onChange={(e) => patchAccount({ confirmPassword: e.target.value })}
          error={pick(errors, showErrors, "do not match")}
        />

        <button
          type="button"
          onClick={() => setReveal((v) => !v)}
          className="self-start text-[0.75rem] font-medium text-ink-soft underline decoration-line-strong underline-offset-4 transition-colors hover:text-ink"
        >
          {reveal ? "Hide passwords" : "Show passwords"}
        </button>

        <div className="rule" />

        {!federated ? (
          <div className="flex items-start gap-3 rounded-xl border border-line-strong/80 bg-canvas/60 px-4 py-3.5">
            <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-brass" />
            <p className="text-[0.8125rem] leading-relaxed text-muted">
              <span className="font-semibold text-ink">Your role: Faculty Adviser.</span>{" "}
              For a centralized (unitary) council the Faculty Adviser is the founding
              administrator with full access. After setup you can invite officers and
              set their position and permissions.
            </p>
          </div>
        ) : (
          <div className="flex items-start gap-3 rounded-xl border border-line-strong/80 bg-canvas/60 px-4 py-3.5">
            <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-brass" />
            <p className="text-[0.8125rem] leading-relaxed text-muted">
              You are registering the University Student Government, so this
              account is the USG officer. Local councils are created later by
              inviting an officer into each campus.
            </p>
          </div>
        )}
      </div>
    </StepShell>
  );
}
