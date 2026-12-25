import React, { useEffect, useState } from "react";
import { Lock, MailCheck, RotateCcw, ShieldAlert } from "lucide-react";
import { usePortal } from "../PortalContext";

type Remaining = { days: number; hours: number; minutes: number; seconds: number; done: boolean };

function remainingUntil(iso: string): Remaining {
  const target = new Date(iso).getTime();
  const ms = Math.max(0, target - Date.now());
  const total = Math.floor(ms / 1000);
  return {
    days: Math.floor(total / 86_400),
    hours: Math.floor((total % 86_400) / 3_600),
    minutes: Math.floor((total % 3_600) / 60),
    seconds: total % 60,
    done: ms <= 0,
  };
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-PH", {
      month: "long",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

const UNITS: Array<[keyof Remaining, string]> = [
  ["days", "Days"],
  ["hours", "Hours"],
  ["minutes", "Minutes"],
  ["seconds", "Seconds"],
];

/**
 * The only screen the organization can reach while a self-deletion countdown
 * is running. Everyone sees the same clock; the owner also gets the "undo"
 * letter request, which is the one action that can still stop the purge.
 */
export const AccountLockScreen: React.FC = () => {
  const { lock, signOut, triggerRefresh } = usePortal();
  const [remaining, setRemaining] = useState<Remaining>(() =>
    remainingUntil(lock?.scheduledFor ?? new Date().toISOString()),
  );
  const [undoState, setUndoState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [undoMessage, setUndoMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!lock) return;
    const timer = window.setInterval(() => {
      setRemaining(remainingUntil(lock.scheduledFor));
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [lock]);

  const canUndo = Boolean(lock?.canUndo && lock?.isOwner);
  const undoDeadline = lock?.undoDeadline ? formatDate(lock.undoDeadline) : "";

  if (!lock) return null;

  const requestUndo = async () => {
    setUndoState("sending");
    setUndoMessage(null);
    try {
      const response = await fetch("/api/account/self-delete/undo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
      };
      if (!response.ok || !data.ok) {
        throw new Error(data.message ?? "We could not send the reactivation email.");
      }
      setUndoState("sent");
      setUndoMessage(data.message ?? "Check your inbox for the reactivation link.");
      triggerRefresh();
    } catch (error) {
      setUndoState("error");
      setUndoMessage(error instanceof Error ? error.message : "Something went wrong.");
    }
  };

  return (
    <div className="min-h-screen bg-[#FAFAF7] flex flex-col items-center justify-center px-5 py-12">
      <div className="w-full max-w-2xl rounded-[20px] hairline-border bg-white shadow-[0_18px_60px_rgba(13,33,53,0.08)] overflow-hidden">
        <div className="bg-[#0D2135] px-7 py-6 text-white">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/10">
              <Lock className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[11px] uppercase tracking-[0.16em] text-white/60">Account locked</p>
              <h1 className="font-serif-title text-[22px] leading-tight">
                {lock.organizationName}
              </h1>
            </div>
          </div>
        </div>

        <div className="px-7 py-7 flex flex-col gap-6">
          <div className="flex items-start gap-3 rounded-[12px] bg-[#FBEAEA] px-4 py-3 text-[#8A3434]">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
            <p className="text-[13px] leading-relaxed">
              The USG account has asked to delete itself and every account under it. All
              dashboards in this organization are locked until the countdown ends or the
              owner reactivates the account.
            </p>
          </div>

          <div>
            <p className="text-[11px] uppercase tracking-[0.14em] text-[#7D8EA1]">
              Deletion runs in
            </p>
            <div className="mt-3 grid grid-cols-4 gap-2">
              {UNITS.map(([key, label]) => (
                <div
                  key={key}
                  className="rounded-[12px] bg-[#F4F2EA] px-2 py-3 text-center"
                >
                  <p className="font-serif-title text-[26px] leading-none tabular-nums text-[#0D2135]">
                    {String(remaining[key]).padStart(2, "0")}
                  </p>
                  <p className="mt-1 text-[10px] uppercase tracking-[0.1em] text-[#7D8EA1]">
                    {label}
                  </p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[12px] text-[#4A6580]">
              Scheduled for <span className="font-semibold text-[#0D2135]">{formatDate(lock.scheduledFor)}</span>.
            </p>
          </div>

          {canUndo ? (
            <div className="rounded-[12px] hairline-border bg-[#FAFAF7] px-4 py-4">
              <div className="flex items-start gap-3">
                <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#A8822F]" />
                <div className="flex flex-col gap-2">
                  <p className="text-[13px] font-semibold text-[#0D2135]">
                    Changed your mind? You can still stop this.
                  </p>
                  <p className="text-[12px] leading-relaxed text-[#4A6580]">
                    Pressing undo emails you a letter with a reactivate button. The deletion
                    is cancelled only after you open that link. The undo window closes on{" "}
                    <span className="font-semibold text-[#0D2135]">{undoDeadline}</span>.
                  </p>
                  <button
                    type="button"
                    onClick={() => void requestUndo()}
                    disabled={undoState === "sending" || undoState === "sent"}
                    className="mt-1 inline-flex w-fit items-center gap-2 rounded-[8px] bg-[#16324F] px-4 py-2 text-[12px] font-semibold text-white hover:bg-[#0D2135] disabled:opacity-60"
                  >
                    <RotateCcw className="h-4 w-4" />
                    {undoState === "sending"
                      ? "Sending the letter…"
                      : undoState === "sent"
                        ? "Letter sent"
                        : "Undo decision"}
                  </button>
                  {undoMessage && (
                    <p
                      className={`text-[12px] ${
                        undoState === "error" ? "text-[#A64545]" : "text-[#4F7A5A]"
                      }`}
                    >
                      {undoMessage}
                    </p>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <p className="rounded-[12px] bg-[#F4F2EA] px-4 py-3 text-[12px] leading-relaxed text-[#4A6580]">
              {lock.isOwner
                ? "The undo window has closed. The deletion will run when the countdown reaches zero."
                : "The USG owner is the only one who can cancel this deletion. Contact them if this was a mistake."}
            </p>
          )}

          <div className="flex items-center justify-between border-t border-[rgba(22,50,79,0.08)] pt-4">
            <p className="text-[11px] text-[#7D8EA1]">
              Your records stay intact until the countdown ends.
            </p>
            <button
              type="button"
              onClick={() => void signOut()}
              className="text-[12px] font-semibold text-[#4A6580] hover:text-[#0D2135]"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
