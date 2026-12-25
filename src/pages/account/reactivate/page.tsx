"use client";

import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CheckCircle2, ShieldAlert } from "lucide-react";

type State =
  | { kind: "loading" }
  | { kind: "ok"; organizationName: string }
  | { kind: "error"; message: string };

/**
 * The target of the "Reactivate account" button in the undo letter. The token
 * is the credential, so this page works while the dashboard is still locked.
 */
export default function ReactivateAccountPage() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const [state, setState] = useState<State>(() =>
    token
      ? { kind: "loading" }
      : { kind: "error", message: "This link is missing its reactivation token." },
  );

  useEffect(() => {
    if (!token) return;

    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/account/reactivate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });
        const data = (await response.json().catch(() => ({}))) as {
          ok?: boolean;
          organizationName?: string;
          message?: string;
        };
        if (cancelled) return;
        if (!response.ok || !data.ok) {
          setState({
            kind: "error",
            message: data.message ?? "This reactivation link is invalid or has already been used.",
          });
          return;
        }
        setState({
          kind: "ok",
          organizationName: data.organizationName ?? "your organization",
        });
      } catch {
        if (!cancelled) {
          setState({
            kind: "error",
            message: "We could not reach the server. Try opening the link again.",
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <main className="min-h-screen bg-[#FAFAF7] flex items-center justify-center px-5 py-12">
      <div className="w-full max-w-md rounded-[20px] hairline-border bg-white shadow-[0_18px_60px_rgba(13,33,53,0.08)] overflow-hidden">
        <div className="bg-[#0D2135] px-6 py-6 text-white">
          <p className="text-[11px] uppercase tracking-[0.16em] text-white/60">SmartGov</p>
          <h1 className="mt-1 font-serif-title text-[24px] leading-tight">Account reactivation</h1>
        </div>

        <div className="px-6 py-7">
          {state.kind === "loading" && (
            <p className="text-[13px] text-[#4A6580]">Checking your reactivation link…</p>
          )}

          {state.kind === "ok" && (
            <div className="flex flex-col items-center text-center gap-4">
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[#EAF2EC] text-[#4F7A5A]">
                <CheckCircle2 className="h-6 w-6" />
              </span>
              <div>
                <h2 className="text-[18px] font-semibold text-[#0D2135]">
                  Your account was reactivated
                </h2>
                <p className="mt-2 text-[13px] leading-relaxed text-[#4A6580]">
                  The scheduled deletion of{" "}
                  <span className="font-semibold text-[#0D2135]">{state.organizationName}</span>{" "}
                  was cancelled. Every dashboard is unlocked and everyone under you can sign in
                  again.
                </p>
              </div>
              <Link
                to="/login"
                className="mt-2 inline-flex w-full items-center justify-center rounded-[8px] bg-[#16324F] px-4 py-2.5 text-[12px] font-semibold text-white hover:bg-[#0D2135]"
              >
                Go to login
              </Link>
            </div>
          )}

          {state.kind === "error" && (
            <div className="flex flex-col items-center text-center gap-4">
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[#FBEAEA] text-[#A64545]">
                <ShieldAlert className="h-6 w-6" />
              </span>
              <div>
                <h2 className="text-[18px] font-semibold text-[#0D2135]">
                  We could not reactivate the account
                </h2>
                <p className="mt-2 text-[13px] leading-relaxed text-[#4A6580]">
                  {state.message}
                </p>
              </div>
              <Link
                to="/login"
                className="mt-2 inline-flex w-full items-center justify-center rounded-[8px] bg-[#16324F] px-4 py-2.5 text-[12px] font-semibold text-white hover:bg-[#0D2135]"
              >
                Go to login
              </Link>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
