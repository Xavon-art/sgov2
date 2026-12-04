import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronLeft,
  Plus,
  Send,
  ShieldAlert,
  Trash2,
  Wallet,
} from "lucide-react";
import { useAuth, usePortal } from "../PortalContext";
import { ProgressSteps } from "../components/ui/ProgressSteps";
import { formatPhp } from "../components/budget/budgetUtils";

type Period = {
  id: string;
  label: string;
  startsOn: string;
  endsOn: string;
  status: string;
};

type Overview = {
  ok?: boolean;
  period?: Period | null;
  summary?: { remaining?: number };
};

type LineItem = { label: string; quantity: string; unitCost: string };

const inputClass =
  "mt-1 w-full px-3 py-2 rounded-[8px] hairline-border text-[13px] text-[#0D2135] bg-[#FCFCFA] focus:outline-none focus:ring-2 focus:ring-[#C9A24B]/40";

function todayInput(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/**
 * LSG files a budget request as a full page, mirroring the assignment flow on
 * the Submissions page: one header, three steps, then a review page.
 */
export const BudgetRequestPage: React.FC = () => {
  const navigate = useNavigate();
  const { pushToast } = useAuth();
  const portal = usePortal();
  const [searchParams] = useSearchParams();
  const periodParam = searchParams.get("periodId") || "";
  const ownCouncilName = portal.ownCouncil?.name ?? "Your council";

  const [step, setStep] = useState(1);
  const [period, setPeriod] = useState<Period | null>(null);
  const [remaining, setRemaining] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [justification, setJustification] = useState("");
  const [items, setItems] = useState<LineItem[]>([{ label: "", quantity: "1", unitCost: "0" }]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const query = periodParam ? `?periodId=${encodeURIComponent(periodParam)}` : "";
        const res = await fetch(`/api/budget/overview${query}`, { cache: "no-store" });
        const payload = (await res.json().catch(() => ({}))) as Overview;
        if (cancelled) return;
        if (res.ok && payload.ok) {
          setPeriod(payload.period ?? null);
          setRemaining(Number(payload.summary?.remaining ?? 0));
        } else {
          setError("Could not load your budget period.");
        }
      } catch {
        if (!cancelled) setError("Could not load your budget period.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [periodParam]);

  const periodOpen = Boolean(
    period &&
      period.status === "open" &&
      todayInput() >= period.startsOn.slice(0, 10) &&
      todayInput() <= period.endsOn.slice(0, 10),
  );

  const total = useMemo(
    () =>
      items.reduce(
        (sum, item) =>
          sum + Math.max(0, Number(item.quantity || 0)) * Math.max(0, Number(item.unitCost || 0)),
        0,
      ),
    [items],
  );

  const filledItems = items.filter((item) => item.label.trim());

  const patchItem = (index: number, patch: Partial<LineItem>) => {
    setItems((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const goToStep = (next: number) => {
    if (next > 1 && title.trim().length < 4) {
      setError("Give this request a clear title so USG knows what it is for.");
      setStep(1);
      return;
    }
    if (next > 2 && filledItems.length === 0) {
      setError("Add at least one line item so USG can see what the money covers.");
      setStep(2);
      return;
    }
    setError(null);
    setStep(next);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!period) {
      setError("No budget period is open yet.");
      setStep(1);
      return;
    }
    if (title.trim().length < 4) {
      setError("Give this request a clear title so USG knows what it is for.");
      setStep(1);
      return;
    }
    if (filledItems.length === 0) {
      setError("Add at least one line item so USG can see what the money covers.");
      setStep(2);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/budget/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          unitId: portal.ownCouncil?.id || undefined,
          periodId: period.id,
          title: title.trim(),
          justification: justification.trim(),
          items: filledItems.map((item) => ({
            label: item.label.trim(),
            quantity: Number(item.quantity || 0),
            unitCost: Number(item.unitCost || 0),
          })),
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        budgetId?: string;
        message?: string;
      };
      if (!res.ok || !payload.ok) {
        throw new Error(payload.message || "Unable to file the request.");
      }
      portal.triggerRefresh();
      pushToast("Request filed", `${formatPhp(total)} is now waiting for USG review.`, "success");
      navigate(
        payload.budgetId
          ? `/app/budget/requests/${encodeURIComponent(payload.budgetId)}`
          : "/app/budget",
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : "Try again.";
      setError(message);
      pushToast("Could not file request", message, "error");
    } finally {
      setSaving(false);
    }
  };

  if (!loading && !period) {
    return (
      <div className="max-w-[560px] mx-auto flex flex-col items-center gap-3 py-20 text-center">
        <Wallet className="w-8 h-8 text-[#A8822F]" />
        <h1 className="font-serif-title text-[24px] font-semibold text-[#0D2135]">
          No budget period is open
        </h1>
        <p className="text-[13px] text-[#4A6580]">
          USG has not opened a budget period yet. Once they do, you can file a request here.
        </p>
        <Link
          to="/app/budget"
          className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold hover:bg-[#0D2135]"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Spend
        </Link>
      </div>
    );
  }

  if (period && !periodOpen) {
    return (
      <div className="max-w-[560px] mx-auto flex flex-col items-center gap-3 py-20 text-center">
        <ShieldAlert className="w-8 h-8 text-[#A8822F]" />
        <h1 className="font-serif-title text-[24px] font-semibold text-[#0D2135]">
          The budget period is closed
        </h1>
        <p className="text-[13px] text-[#4A6580]">
          {period.label} is not accepting new requests right now. Ask USG when the next window
          opens.
        </p>
        <Link
          to="/app/budget"
          className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold hover:bg-[#0D2135]"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Spend
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-[740px] mx-auto flex flex-col gap-6 pb-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold text-[#4A6580] uppercase tracking-wider mb-1">
            Legislative &amp; Fiscal Action · Budget Request
          </p>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">
            New budget request
          </h1>
          <p className="text-[13px] text-[#4A6580] mt-0.5">
            {ownCouncilName}
            {period ? ` · ${period.label}` : ""}
          </p>
        </div>
        <Link
          to="/app/budget"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#F4F2EA] text-[12px] font-medium text-[#16324F] hover:bg-[#EAE7DC] self-start sm:self-auto"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Spend
        </Link>
      </div>

      <ProgressSteps
        steps={["Purpose", "Line items", "Review & submit"]}
        currentStep={step}
        onSelectStep={(next) => {
          if (next < step) goToStep(next);
        }}
      />

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[10px] border border-[#A64545]/25 bg-[#FBEAEA] px-3.5 py-2.5 text-[11px] font-medium text-[#A64545]"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={submit} className="rounded-[16px] bg-white p-5 hairline-border">
        {step === 1 && (
          <div className="flex flex-col gap-4">
            <div>
              <h2 className="text-[14px] font-semibold text-[#0D2135]">Step 1: Purpose</h2>
              <p className="text-[11px] text-[#7D8EA1]">
                Available to request: {formatPhp(remaining)} · tells USG what this is for.
              </p>
            </div>
            <div className="flex items-center gap-3 rounded-[12px] bg-[#F7EFD8] hairline-border px-4 py-3">
              <Wallet className="w-4 h-4 shrink-0 text-[#A8822F]" />
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-[#0D2135]">Filing for {ownCouncilName}</p>
                <p className="text-[10px] text-[#7A5B15]">
                  This request goes straight to USG under your council. No need to pick a council —
                  you are requesting for your own.
                </p>
              </div>
            </div>
            <label className="block text-[11px] font-semibold text-[#4A6580]">
              What is this request for?
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                className={inputClass}
                placeholder="Leadership summit materials"
              />
            </label>
            <label className="block text-[11px] font-semibold text-[#4A6580]">
              Why does your council need it?
              <textarea
                rows={3}
                value={justification}
                onChange={(event) => setJustification(event.target.value)}
                className={inputClass}
                placeholder="Explain the purpose so USG can decide quickly."
              />
            </label>
          </div>
        )}

        {step === 2 && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-[14px] font-semibold text-[#0D2135]">Step 2: Line items</h2>
                <p className="text-[11px] text-[#7D8EA1]">
                  Break the request down so every peso is accounted for.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setItems((current) => [...current, { label: "", quantity: "1", unitCost: "0" }])}
                className="inline-flex items-center gap-1 rounded-[8px] bg-white px-2.5 py-1.5 hairline-border text-[11px] font-semibold text-[#16324F] hover:bg-[#F4F2EA]"
              >
                <Plus className="w-3.5 h-3.5" /> Add line
              </button>
            </div>
            <div className="space-y-2">
              {items.map((item, index) => (
                <div key={index} className="grid grid-cols-[1fr_64px_96px_28px] gap-1.5 items-center">
                  <input
                    value={item.label}
                    onChange={(event) => patchItem(index, { label: event.target.value })}
                    placeholder="Item or service"
                    className="px-2 py-1.5 rounded-[6px] hairline-border text-[12px] bg-[#FCFCFA]"
                  />
                  <input
                    type="number"
                    min="1"
                    value={item.quantity}
                    onChange={(event) => patchItem(index, { quantity: event.target.value })}
                    placeholder="Qty"
                    className="px-2 py-1.5 rounded-[6px] hairline-border text-[12px] bg-[#FCFCFA]"
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={item.unitCost}
                    onChange={(event) => patchItem(index, { unitCost: event.target.value })}
                    placeholder="Unit cost"
                    className="px-2 py-1.5 rounded-[6px] hairline-border text-[12px] bg-[#FCFCFA]"
                  />
                  <button
                    type="button"
                    onClick={() => setItems((current) => current.filter((_, i) => i !== index))}
                    className="p-1 text-[#A64545] hover:bg-[#FBEAEA] rounded-[6px]"
                    title="Remove line"
                    aria-label={`Remove line ${index + 1}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
            <p className="text-right text-[13px] font-semibold text-[#0D2135]">
              Total: {formatPhp(total)}
            </p>
          </div>
        )}

        {step === 3 && (
          <div className="flex flex-col gap-4">
            <div>
              <h2 className="text-[14px] font-semibold text-[#0D2135]">Step 3: Review &amp; submit</h2>
              <p className="text-[11px] text-[#7D8EA1]">
                After filing, USG reviews it and you follow every decision here.
              </p>
            </div>
            <dl className="grid grid-cols-1 gap-2 rounded-[12px] bg-[#FAFAF7] p-3.5 text-[12px] hairline-border sm:grid-cols-2">
              <div className="sm:col-span-2">
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1]">Request</dt>
                <dd className="mt-0.5 font-semibold text-[#0D2135]">{title.trim() || "—"}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1]">Council</dt>
                <dd className="mt-0.5 text-[#0D2135]">{ownCouncilName}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1]">Period</dt>
                <dd className="mt-0.5 text-[#0D2135]">{period?.label ?? "—"}</dd>
              </div>
              {justification.trim() && (
                <div className="sm:col-span-2">
                  <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1]">Purpose</dt>
                  <dd className="mt-0.5 whitespace-pre-line text-[#4A6580]">{justification.trim()}</dd>
                </div>
              )}
              <div className="sm:col-span-2">
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1]">
                  Line items ({filledItems.length})
                </dt>
                <dd className="mt-1">
                  <ul className="divide-y divide-[rgba(22,50,79,0.06)]">
                    {filledItems.map((item, index) => (
                      <li key={`${item.label}-${index}`} className="flex items-center justify-between gap-3 py-1.5">
                        <span className="min-w-0 truncate text-[#0D2135]">{item.label}</span>
                        <span className="shrink-0 tabular-nums text-[#4A6580]">
                          {Number(item.quantity || 0)} × {formatPhp(Number(item.unitCost || 0))}
                        </span>
                      </li>
                    ))}
                  </ul>
                </dd>
              </div>
              <div className="sm:col-span-2 border-t border-[rgba(22,50,79,0.08)] pt-2">
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1]">Total</dt>
                <dd className="mt-0.5 font-serif-title text-[22px] font-semibold text-[#0D2135]">
                  {formatPhp(total)}
                </dd>
              </div>
            </dl>
          </div>
        )}

        <div className="mt-4 flex flex-col-reverse items-stretch gap-2 border-t border-[rgba(22,50,79,0.08)] pt-3 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            onClick={() => (step === 1 ? navigate("/app/budget") : goToStep(step - 1))}
            className="inline-flex items-center justify-center gap-1.5 rounded-[8px] bg-white px-3 py-2 text-[11px] font-semibold text-[#4A6580] hairline-border hover:bg-[#F4F2EA]"
          >
            {step === 1 ? "Cancel" : (
              <>
                <ChevronLeft className="h-3.5 w-3.5" /> Back
              </>
            )}
          </button>
          <button
            type="submit"
            disabled={saving}
            onClick={(event) => {
              if (step < 3) {
                event.preventDefault();
                goToStep(step + 1);
              }
            }}
            className="inline-flex items-center justify-center gap-1.5 rounded-[8px] bg-[#E7D3A1] px-4 py-2 text-[11px] font-semibold text-[#0D2135] hover:bg-[#DFC484] disabled:opacity-50"
          >
            {step < 3 ? (
              "Continue"
            ) : saving ? (
              "Filing…"
            ) : (
              <>
                <Send className="h-3.5 w-3.5" /> File request
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
