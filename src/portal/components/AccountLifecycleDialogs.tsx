import React, { useState } from "react";
import { AlertTriangle, Mail, ShieldAlert, Trash2, X } from "lucide-react";

export type ManagedAccount = {
  id: string;
  email: string;
  displayName: string | null;
  accountKind: string;
  isUnitAccount: boolean;
  status: string;
  statusLabel: string;
  unitName: string | null;
  deactivatedAt: string | null;
  createdAt: string;
};

type Tone = "success" | "error" | "warning" | "info";
type PushToast = (title: string, detail?: string, tone?: Tone) => void;

function Overlay({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D2135]/45 px-4 py-8">
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-[16px] bg-white shadow-2xl">
        <div className="flex items-start justify-end gap-4 px-5 py-3 hairline-b">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-[8px] p-1.5 text-[#7D8EA1] hover:bg-[#F4F2EA] hover:text-[#0D2135]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

async function postJson<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as T & { message?: string };
  if (!response.ok || (data as { ok?: boolean }).ok === false) {
    throw new Error(data.message ?? "That did not work. Please try again.");
  }
  return data;
}

/**
 * Two-step confirmation for retiring an account under the USG. The account is
 * untouched until the passcode mailed to the owner comes back correct.
 */
export const AccountActionDialog: React.FC<{
  account: ManagedAccount;
  action: "deactivate" | "delete";
  onClose: () => void;
  onDone: (message: string) => void;
  pushToast: PushToast;
}> = ({ account, action, onClose, onDone, pushToast }) => {
  const [step, setStep] = useState<"confirm" | "code">("confirm");
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const label = action === "delete" ? "Delete account" : "Deactivate account";
  const name = account.displayName || account.email;
  const verb = action === "delete" ? "delete" : "deactivate";

  const requestCode = async () => {
    setBusy(true);
    setError(null);
    try {
      const data = await postJson<{
        challengeId: string;
        delivered: boolean;
        message?: string;
      }>("/api/account/actions/request", { targetId: account.id, action });
      setChallengeId(data.challengeId);
      setStep("code");
      setNotice(data.message ?? "Check your inbox for the code.");
      if (!data.delivered) {
        pushToast("Email not sent", data.message ?? "Check the mail settings.", "warning");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the code.");
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!challengeId) return;
    setBusy(true);
    setError(null);
    try {
      const data = await postJson<{ message?: string }>("/api/account/actions/confirm", {
        challengeId,
        code: code.trim(),
      });
      onDone(data.message ?? `The account was ${verb}d.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not confirm the code.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Overlay onClose={busy ? () => undefined : onClose}>
      <div className="px-5 pb-5">
        <div className="flex items-start gap-3">
          <span
            className={`mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
              action === "delete" ? "bg-[#FBEAEA] text-[#A64545]" : "bg-[#E7D3A1]/40 text-[#A8822F]"
            }`}
          >
            {action === "delete" ? <Trash2 className="h-5 w-5" /> : <ShieldAlert className="h-5 w-5" />}
          </span>
          <div>
            <h2 className="text-[16px] font-semibold text-[#0D2135]">{label}</h2>
            <p className="mt-1 text-[13px] text-[#4A6580]">
              {name} {account.unitName ? `· ${account.unitName}` : ""}
            </p>
          </div>
        </div>

        {step === "confirm" ? (
          <div className="mt-5 flex flex-col gap-4">
            <p className="text-[13px] leading-relaxed text-[#4A6580]">
              {action === "delete"
                ? "Deleting removes the account and frees its seat. Records it authored stay with the organization under your own account. This cannot be undone."
                : "Deactivating suspends the account. Its records stay attributable, and you can reactivate it later from this page."}
            </p>
            <div className="rounded-[12px] bg-[#F4F2EA] px-4 py-3 text-[12px] leading-relaxed text-[#4A6580]">
              To make sure this is really the USG owner, we will email a 6-digit confirmation
              code to your own address. Enter it on the next step.
            </div>
            {error && <p className="text-[12px] text-[#A64545]">{error}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-[8px] bg-[#F4F2EA] px-4 py-2 text-[12px] font-medium text-[#16324F]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void requestCode()}
                disabled={busy}
                className={`inline-flex items-center gap-2 rounded-[8px] px-4 py-2 text-[12px] font-semibold text-white disabled:opacity-60 ${
                  action === "delete" ? "bg-[#A64545] hover:bg-[#8A3434]" : "bg-[#16324F] hover:bg-[#0D2135]"
                }`}
              >
                <Mail className="h-4 w-4" />
                {busy ? "Sending…" : "Email me a code"}
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 flex flex-col gap-4">
            {notice && <p className="text-[12px] text-[#4F7A5A]">{notice}</p>}
            <label className="text-[12px] font-semibold text-[#0D2135]">
              Confirmation code
            </label>
            <input
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric"
              autoFocus
              placeholder="000000"
              className="w-full rounded-[8px] bg-[#FAFAF7] hairline-border px-3 py-3 text-center font-mono text-[22px] tracking-[0.35em] text-[#0D2135]"
            />
            <p className="text-[11px] text-[#7D8EA1]">
              The code expires in 15 minutes. Requesting a new one replaces this one.
            </p>
            {error && <p className="text-[12px] text-[#A64545]">{error}</p>}
            <div className="flex justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setStep("confirm");
                  setCode("");
                  setError(null);
                }}
                disabled={busy}
                className="rounded-[8px] bg-[#F4F2EA] px-4 py-2 text-[12px] font-medium text-[#16324F] disabled:opacity-60"
              >
                Resend
              </button>
              <button
                type="button"
                onClick={() => void confirm()}
                disabled={busy || code.length !== 6}
                className="rounded-[8px] bg-[#16324F] px-4 py-2 text-[12px] font-semibold text-white hover:bg-[#0D2135] disabled:opacity-60"
              >
                {busy ? "Checking…" : `Confirm ${verb}`}
              </button>
            </div>
          </div>
        )}
      </div>
    </Overlay>
  );
};

/**
 * The multi-question self-deletion flow. The final call only schedules the
 * deletion; the actual purge happens after the three-day countdown.
 */
export const SelfDeleteDialog: React.FC<{
  organizationName: string;
  onClose: () => void;
  onDone: () => void;
}> = ({ organizationName, onClose, onDone }) => {
  const [step, setStep] = useState<"consequences" | "phrase" | "final">("consequences");
  const [understood, setUnderstood] = useState({
    understandIrreversible: false,
    understandEveryone: false,
    understandData: false,
  });
  const [phrase, setPhrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const allChecked =
    understood.understandIrreversible &&
    understood.understandEveryone &&
    understood.understandData;
  const phraseOk = phrase.trim().toUpperCase() === "DELETE MY ACCOUNT";

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const data = await postJson<{ message?: string }>("/api/account/self-delete", {
        confirmation: { ...understood, confirmPhrase: phrase },
      });
      void data;
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not schedule the deletion.");
    } finally {
      setBusy(false);
    }
  };

  const questions: Array<{ key: keyof typeof understood; label: string; detail: string }> = [
    {
      key: "understandIrreversible",
      label: "I understand this cannot be undone after the countdown.",
      detail: "Once the three days end, the account and its data are purged.",
    },
    {
      key: "understandEveryone",
      label: "I understand every account under me is deleted too.",
      detail: "USG officers and all LSG council accounts in this organization lose access.",
    },
    {
      key: "understandData",
      label: "I understand all organization data is removed.",
      detail: "Submissions, budgets, events, surveys, messages, and files go with it.",
    },
  ];

  return (
    <Overlay onClose={busy ? () => undefined : onClose}>
      <div className="px-5 pb-5">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#FBEAEA] text-[#A64545]">
            <AlertTriangle className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-[16px] font-semibold text-[#0D2135]">Delete my account</h2>
            <p className="mt-1 text-[13px] text-[#4A6580]">{organizationName}</p>
          </div>
        </div>

        {step === "consequences" && (
          <div className="mt-5 flex flex-col gap-4">
            <p className="text-[13px] leading-relaxed text-[#4A6580]">
              This removes your USG account, every account under it, and all of the
              organization's data. Every dashboard locks for three days before the purge.
              You can undo the decision during the first two days.
            </p>
            <div className="flex flex-col gap-3">
              {questions.map((question) => (
                <label
                  key={question.key}
                  className="flex cursor-pointer items-start gap-3 rounded-[12px] hairline-border bg-[#FAFAF7] px-4 py-3"
                >
                  <input
                    type="checkbox"
                    checked={understood[question.key]}
                    onChange={(event) =>
                      setUnderstood((current) => ({
                        ...current,
                        [question.key]: event.target.checked,
                      }))
                    }
                    className="mt-0.5 h-4 w-4 accent-[#A64545]"
                  />
                  <span>
                    <span className="block text-[12px] font-semibold text-[#0D2135]">
                      {question.label}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-[#7D8EA1]">
                      {question.detail}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-[8px] bg-[#F4F2EA] px-4 py-2 text-[12px] font-medium text-[#16324F]"
              >
                Keep my account
              </button>
              <button
                type="button"
                disabled={!allChecked}
                onClick={() => setStep("phrase")}
                className="rounded-[8px] bg-[#A64545] px-4 py-2 text-[12px] font-semibold text-white hover:bg-[#8A3434] disabled:opacity-50"
              >
                Continue
              </button>
            </div>
          </div>
        )}

        {step === "phrase" && (
          <div className="mt-5 flex flex-col gap-4">
            <p className="text-[13px] leading-relaxed text-[#4A6580]">
              Type <span className="font-semibold text-[#0D2135]">DELETE MY ACCOUNT</span> to
              prove you mean this. Case does not matter.
            </p>
            <input
              value={phrase}
              onChange={(event) => setPhrase(event.target.value)}
              autoFocus
              placeholder="DELETE MY ACCOUNT"
              className="w-full rounded-[8px] bg-[#FAFAF7] hairline-border px-3 py-2 text-[13px] text-[#0D2135]"
            />
            <div className="flex justify-between gap-2">
              <button
                type="button"
                onClick={() => setStep("consequences")}
                className="rounded-[8px] bg-[#F4F2EA] px-4 py-2 text-[12px] font-medium text-[#16324F]"
              >
                Back
              </button>
              <button
                type="button"
                disabled={!phraseOk}
                onClick={() => setStep("final")}
                className="rounded-[8px] bg-[#A64545] px-4 py-2 text-[12px] font-semibold text-white hover:bg-[#8A3434] disabled:opacity-50"
              >
                Continue
              </button>
            </div>
          </div>
        )}

        {step === "final" && (
          <div className="mt-5 flex flex-col gap-4">
            <div className="rounded-[12px] bg-[#FBEAEA] px-4 py-3 text-[12px] leading-relaxed text-[#8A3434]">
              Last check. Pressing the button below schedules the deletion of{" "}
              <span className="font-semibold">{organizationName}</span> and everyone in it,
              starting a three-day countdown. It does not delete anything immediately.
            </div>
            {error && <p className="text-[12px] text-[#A64545]">{error}</p>}
            <div className="flex justify-between gap-2">
              <button
                type="button"
                onClick={() => setStep("phrase")}
                disabled={busy}
                className="rounded-[8px] bg-[#F4F2EA] px-4 py-2 text-[12px] font-medium text-[#16324F] disabled:opacity-60"
              >
                Back
              </button>
              <button
                type="button"
                onClick={() => void submit()}
                disabled={busy}
                className="rounded-[8px] bg-[#A64545] px-4 py-2 text-[12px] font-semibold text-white hover:bg-[#8A3434] disabled:opacity-60"
              >
                {busy ? "Scheduling…" : "Schedule deletion"}
              </button>
            </div>
          </div>
        )}
      </div>
    </Overlay>
  );
};
