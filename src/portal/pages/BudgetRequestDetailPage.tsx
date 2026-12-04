import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { AlertTriangle, ArrowLeft, Check, ClipboardCheck, FileText, Trash2, X } from "lucide-react";
import { useAuth, useScope } from "../PortalContext";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { StatusPill } from "../components/ui/StatusPill";
import { BudgetTracker } from "../components/budget/BudgetTracker";
import {
  budgetIsOpen,
  budgetPill,
  budgetStatusLabel,
  formatDate,
  formatPhp,
} from "../components/budget/budgetUtils";

type BudgetRow = {
  id: string;
  unitId?: string;
  unitName?: string;
  unitType?: string;
  campusName?: string;
  periodLabel?: string;
  eventTitle?: string | null;
  title: string;
  status: string;
  requestedTotal: number;
  approvedTotal?: number | null;
  spent?: number;
  decisionRemark?: string | null;
  createdAt: string;
};

type Overview = {
  ok?: boolean;
  period?: { id: string; label: string } | null;
  budgets?: BudgetRow[];
  summary?: { remaining?: number };
};

type DecisionKind = "approved" | "returned" | "rejected";

const inputClass =
  "mt-1 w-full px-3 py-2 rounded-[8px] hairline-border text-[13px] text-[#0D2135] bg-[#FCFCFA] focus:outline-none focus:ring-2 focus:ring-[#C9A24B]/40";

/**
 * One page for both sides of a budget request: the council follows the
 * decision, USG reviews and decides. Mirrors the review page for submissions.
 */
export const BudgetRequestDetailPage: React.FC = () => {
  const { id = "" } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { pushToast } = useAuth();
  const { isUsg } = useScope();
  const [searchParams] = useSearchParams();
  const periodParam = searchParams.get("periodId") || "";
  const reviewMode = location.pathname.endsWith("/review");

  const [budget, setBudget] = useState<BudgetRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [decision, setDecision] = useState<DecisionKind | null>(null);
  const [amount, setAmount] = useState("");
  const [remark, setRemark] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const query = periodParam ? `?periodId=${encodeURIComponent(periodParam)}` : "";
      const res = await fetch(`/api/budget/overview${query}`, { cache: "no-store" });
      const payload = (await res.json().catch(() => ({}))) as Overview & { message?: string };
      if (!res.ok || !payload.ok) {
        throw new Error(payload.message || "Unable to load this request.");
      }
      const found = (payload.budgets ?? []).find((row) => row.id === id) ?? null;
      setBudget(found);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load this request.");
    } finally {
      setLoading(false);
    }
  }, [id, periodParam]);

  useEffect(() => {
    void load();
  }, [load]);

  const actionable = useMemo(
    () => Boolean(budget && isUsg && budgetIsOpen(budget.status)),
    [budget, isUsg],
  );

  const chooseDecision = (kind: DecisionKind) => {
    if (!budget) return;
    setDecision(kind);
    setAmount(String(budget.requestedTotal ?? 0));
    setRemark("");
    setError(null);
  };

  const submitDecision = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!budget || !decision) return;
    if (decision !== "approved" && remark.trim().length < 2) {
      setError("Tell the council why it was returned or rejected.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/budget/requests/${encodeURIComponent(budget.id)}/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          approvedTotal: decision === "approved" ? Number(amount || 0) : null,
          remark: remark.trim(),
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string };
      if (!res.ok || !payload.ok) {
        throw new Error(payload.message || "Unable to save the decision.");
      }
      pushToast(
        decision === "approved"
          ? "Request approved"
          : decision === "returned"
            ? "Request returned"
            : "Request rejected",
        budget.title,
        "success",
      );
      setDecision(null);
      await load();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Try again.";
      setError(message);
      pushToast("Could not save decision", message, "error");
    } finally {
      setSaving(false);
    }
  };

  const backTarget = `/app/budget${periodParam ? `?periodId=${encodeURIComponent(periodParam)}` : ""}`;

  /** Mirrors the server rule: an approved request stays on the record. */
  const canDelete = Boolean(budget && budget.status !== "approved");

  const removeRequest = async () => {
    if (!budget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/budget/requests/${encodeURIComponent(budget.id)}`, {
        method: "DELETE",
      });
      const payload = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string };
      if (!res.ok || !payload.ok) throw new Error(payload.message || "Could not delete the request.");
      pushToast("Deleted", `${budget.title} is no longer on the budget page.`, "success");
      navigate(backTarget, { replace: true });
    } catch (err) {
      setConfirmDelete(false);
      pushToast(
        "Could not delete request",
        err instanceof Error ? err.message : "Please try again.",
        "error",
      );
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-[860px] mx-auto py-16 text-center text-[12px] text-[#7D8EA1]">
        Loading the request…
      </div>
    );
  }

  if (!budget) {
    return (
      <div className="max-w-[560px] mx-auto flex flex-col items-center gap-3 py-20 text-center">
        <FileText className="w-8 h-8 text-[#A8822F]" />
        <h1 className="font-serif-title text-[24px] font-semibold text-[#0D2135]">
          Request not found
        </h1>
        <p className="text-[13px] text-[#4A6580]">
          {error ?? "This request may belong to another budget period."}
        </p>
        <Link
          to={backTarget}
          className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold hover:bg-[#0D2135]"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Spend
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-[860px] mx-auto flex flex-col gap-5 pb-12">
      <Link to={backTarget} className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#4A6580]">
        <ArrowLeft className="w-4 h-4" /> Back to Spend
      </Link>

      <section className="bg-white rounded-[16px] hairline-border p-6 space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#A8822F]">
              Budget request
            </p>
            <h1 className="font-serif-title text-[24px] font-semibold text-[#0D2135]">
              {budget.title}
            </h1>
            <p className="text-[12px] text-[#4A6580]">
              {budget.unitName ?? "Council"}
              {budget.campusName ? ` · ${budget.campusName}` : ""}
              {budget.periodLabel ? ` · ${budget.periodLabel}` : ""} · filed {formatDate(budget.createdAt)}
              {budget.eventTitle ? ` · ${budget.eventTitle}` : ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <StatusPill status={budgetPill(budget.status)} />
            {canDelete && (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                title="Delete request"
                aria-label={`Delete ${budget.title}`}
                className="rounded-[6px] p-1 text-[#A64545] hover:bg-[#FBEAEA]"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
        {actionable && !reviewMode && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Link
              to={`/app/budget/requests/${encodeURIComponent(budget.id)}/review${
                periodParam ? `?periodId=${encodeURIComponent(periodParam)}` : ""
              }`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#16324F] text-white text-[11px] font-semibold hover:bg-[#0D2135]"
            >
              <ClipboardCheck className="w-3.5 h-3.5" /> Review request
            </Link>
            <span className="text-[11px] text-[#7D8EA1]">
              Waiting for USG's decision.
            </span>
          </div>
        )}
      </section>

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          { label: "Requested", value: formatPhp(budget.requestedTotal) },
          {
            label: "Approved",
            value: budget.approvedTotal == null ? "—" : formatPhp(budget.approvedTotal),
          },
          { label: "Spent", value: formatPhp(budget.spent ?? 0) },
        ].map((item) => (
          <div key={item.label} className="rounded-[12px] bg-white hairline-border px-4 py-3">
            <p className="text-[10px] uppercase tracking-wider text-[#7D8EA1] font-semibold">
              {item.label}
            </p>
            <p className="text-[18px] font-semibold text-[#0D2135] tabular-nums mt-0.5">
              {item.value}
            </p>
          </div>
        ))}
      </section>

      <section className="bg-white rounded-[16px] hairline-border p-5 space-y-3">
        <h2 className="text-[13px] font-semibold text-[#0D2135]">Progress</h2>
        <div className="rounded-[12px] bg-[#FAFAF7] hairline-border p-4">
          <BudgetTracker budget={budget} />
        </div>
        {budget.decisionRemark && (
          <p className="rounded-[8px] bg-[#F7EFD8] px-3 py-2 text-[11px] text-[#7A5B15]">
            <span className="font-semibold">USG remark: </span>
            {budget.decisionRemark}
          </p>
        )}
        <p className="text-[11px] text-[#7D8EA1]">
          {budget.status === "approved"
            ? "USG approved this request. The amount is now part of your council's budget."
            : budget.status === "returned"
              ? "USG asked for changes. File a new request with the revised details."
              : budget.status === "rejected" || budget.status === "declined"
                ? "This request was not approved. You can file a new one for a different purpose."
                : budget.status === "under_review" || budget.status === "submitted"
                  ? "USG is reviewing this request. You will see the decision here."
                  : "This request is waiting for USG."}
        </p>
      </section>

      {reviewMode && actionable && (
        <section className="bg-white rounded-[16px] hairline-border p-5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-[13px] font-semibold text-[#0D2135]">Your decision</h2>
              <p className="text-[11px] text-[#7D8EA1]">
                Approved amount defaults to the requested total. Add a remark when returning or
                rejecting.
              </p>
            </div>
            <span className="text-[11px] font-semibold text-[#4A6580]">
              {budgetStatusLabel(budget.status)}
            </span>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[10px] border border-[#A64545]/25 bg-[#FBEAEA] px-3.5 py-2.5 text-[11px] font-medium text-[#A64545]"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {!decision ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => chooseDecision("rejected")}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-[8px] bg-[#FBEAEA] text-[11px] font-semibold text-[#A64545] hover:bg-[#F7DADA]"
              >
                <X className="w-3.5 h-3.5" /> Reject
              </button>
              <button
                type="button"
                onClick={() => chooseDecision("returned")}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-[8px] bg-white hairline-border text-[11px] font-semibold text-[#4A6580] hover:bg-[#F4F2EA]"
              >
                Return for changes
              </button>
              <button
                type="button"
                onClick={() => chooseDecision("approved")}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-[8px] bg-[#E7D3A1] text-[11px] font-semibold text-[#0D2135] hover:bg-[#DFC484]"
              >
                <Check className="w-3.5 h-3.5" /> Approve
              </button>
            </div>
          ) : (
            <form onSubmit={submitDecision} className="flex flex-col gap-3">
              <p className="text-[12px] font-semibold text-[#0D2135]">
                {decision === "approved"
                  ? "Approve this request"
                  : decision === "returned"
                    ? "Return for revision"
                    : "Reject this request"}
              </p>
              {decision === "approved" && (
                <label className="block text-[11px] font-semibold text-[#4A6580]">
                  Approved amount (₱)
                  <input
                    required
                    type="number"
                    min="0"
                    step="0.01"
                    max={budget.requestedTotal}
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                    className={inputClass}
                  />
                </label>
              )}
              <label className="block text-[11px] font-semibold text-[#4A6580]">
                Remark {decision === "approved" ? "(optional)" : ""}
                <textarea
                  rows={3}
                  value={remark}
                  onChange={(event) => setRemark(event.target.value)}
                  className={inputClass}
                  placeholder={
                    decision === "approved"
                      ? "Any note for the council."
                      : "Tell the council what to change."
                  }
                />
              </label>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDecision(null)}
                  className="px-3 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className={`px-3.5 py-2 rounded-[8px] disabled:opacity-50 text-[12px] font-semibold ${
                    decision === "rejected"
                      ? "bg-[#A64545] text-white hover:bg-[#8E3A3A]"
                      : "bg-[#E7D3A1] text-[#0D2135] hover:bg-[#DFC484]"
                  }`}
                >
                  {saving
                    ? "Saving…"
                    : decision === "approved"
                      ? "Approve"
                      : decision === "returned"
                        ? "Return"
                        : "Reject"}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this request?"
        message={`${budget.title} will be removed from the budget page. This cannot be undone.`}
        confirmLabel="Delete"
        destructive
        loading={deleting}
        onConfirm={() => void removeRequest()}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
};
