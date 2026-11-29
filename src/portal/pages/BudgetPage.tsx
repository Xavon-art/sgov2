import React, { useCallback, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Plus,
  Receipt,
  Wallet,
  SlidersHorizontal,
} from "lucide-react";
import { useAuth, usePortal, useScope } from "../PortalContext";
import type { BudgetRequest, GovEvent } from "../types";
import { StatusPill } from "../components/ui/StatusPill";

function formatPhp(n: number): string {
  return `₱${n.toLocaleString("en-PH")}`;
}

function formatShortDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-PH", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

export const BudgetPage: React.FC = () => {
  const navigate = useNavigate();
  const { pushToast } = useAuth();
  const portal = usePortal();
  const { isUsg, isReadOnlyView, can } = useScope();

  const pool = portal.pool;
  const budgetSummary = portal.budgetSummary;
  const budgets = portal.budgets;
  const requests = portal.requests;
  const events: GovEvent[] = portal.events;

  const [activeTab, setActiveTab] = useState<"all" | "councils" | "events" | "disbursements">("all");
  const [reqOpen, setReqOpen] = useState(false);
  const [reqAmount, setReqAmount] = useState("15000");
  const [reqPurpose, setReqPurpose] = useState("");
  const [reqEvent, setReqEvent] = useState("");
  const [saving, setSaving] = useState(false);

  const activeCouncil = isReadOnlyView ? portal.viewedCouncil : portal.ownCouncil;
  const councilBudget = budgets.find((b) => b.councilId === activeCouncil?.id);
  const remaining = councilBudget ? Math.max(0, councilBudget.allocated - councilBudget.spent) : 0;

  const pendingReleases = requests.filter(
    (r) => r.status === "Pending" || r.status === "In Review"
  );
  const totalReleasePhp = pendingReleases.reduce((sum, r) => sum + r.amount, 0);

  const totalAllocated = budgets.reduce((sum, b) => sum + b.allocated, 0);
  const totalReleased = budgets.reduce((sum, b) => sum + b.released, 0);
  const totalSpent = budgets.reduce((sum, b) => sum + b.spent, 0);

  const handleRequestRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(reqAmount);
    if (!amount || amount <= 0 || !reqPurpose.trim()) {
      pushToast("Invalid request", "Amount and purpose are required.", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/budget/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount,
          purpose: reqPurpose.trim(),
          eventId: reqEvent || undefined,
          documentIds: [],
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || "Failed to create budget request.");
      }
      pushToast(
        "Budget request submitted",
        `PHP ${amount.toLocaleString("en-PH")} for "${reqPurpose.trim()}".`,
        "success"
      );
      setReqOpen(false);
      setReqAmount("15000");
      setReqPurpose("");
      setReqEvent("");
    } catch (err) {
      pushToast(
        "Request failed",
        err instanceof Error ? err.message : "Unable to submit budget request.",
        "error"
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDecideRequest = async (
    id: string,
    decision: "Approved" | "Declined",
    reason?: string
  ) => {
    setSaving(true);
    try {
      const res = await fetch(
        `/api/budget/requests/${encodeURIComponent(id)}/decide`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ decision, reason }),
        }
      );
      if (!res.ok) throw new Error(`Failed to ${decision.toLowerCase()} request.`);
      pushToast(
        `Budget release ${decision.toLowerCase()}`,
        `Request ${decision.toLowerCase()} successfully.`,
        "success"
      );
    } catch (err) {
      pushToast(
        "Decision failed",
        err instanceof Error ? err.message : "Unable to process decision.",
        "error"
      );
    } finally {
      setSaving(false);
    }
  };

  const tabButton = (label: string, value: "all" | "councils" | "events" | "disbursements") => (
    <button
      type="button"
      onClick={() => setActiveTab(value)}
      className={`px-3 py-1.5 rounded-[8px] text-[12px] font-medium transition-colors ${
        activeTab === value
          ? "bg-[#E7D3A1] text-[#0D2135]"
          : "text-[#4A6580] hover:bg-[#16324F]/5 hover:text-[#0D2135]"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">
            Budget
          </h1>
          <p className="text-[13px] text-[#4A6580] mt-1">
            Council allocations, fund releases, and liquidation tracking.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {can.allocateBudget && (
            <button
              type="button"
              onClick={() =>
                pushToast(
                  "Coming soon",
                  "Budget pool allocation will be available in the next release.",
                  "info"
                )
              }
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#16324F] hover:bg-[#F4F2EA] cursor-pointer"
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span>Pool & Allocations</span>
            </button>
          )}
          {can.approveReleases && pendingReleases.length > 0 && (
            <button
              type="button"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[8px] bg-[#E7D3A1] hover:bg-[#DFC484] text-[#0D2135] text-[12px] font-semibold cursor-pointer"
            >
              <Wallet className="w-4 h-4" />
              <span>Review releases ({pendingReleases.length})</span>
            </button>
          )}
        </div>
      </div>

      {activeTab === "all" ? (
        <>
          {isUsg ? (
            <>
              <section className="bg-white rounded-[16px] hairline-border p-5">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h2 className="text-[15px] font-semibold text-[#0D2135]">
                      University Budget Control
                    </h2>
                    <p className="text-[11px] text-[#7D8EA1]">
                      {pool.periodLabel} · Reserve:{ " "}
                      <span
                        className={`font-semibold tabular-nums ${
                          budgetSummary.overAllocated
                            ? "text-[#A64545]"
                            : "text-[#4F7A5A]"
                        }`}
                      >
                        {formatPhp(budgetSummary.unallocatedPool)}
                      </span>
                    </p>
                  </div>
                  <span className="text-[11px] text-[#7D8EA1]">{pool.academicYear}</span>
                </div>
                <div className="grid grid-cols-3 gap-2 py-3 px-3 rounded-[10px] bg-[#F4F2EA] mb-4">
                  <div>
                    <span className="text-[10px] font-semibold text-[#4A6580] uppercase">
                      Allocated
                    </span>
                    <p className="text-[15px] font-semibold text-[#0D2135] tabular-nums mt-0.5">
                      {formatPhp(totalAllocated)}
                    </p>
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-[#4A6580] uppercase">
                      Released
                    </span>
                    <p className="text-[15px] font-semibold text-[#0D2135] tabular-nums mt-0.5">
                      {formatPhp(totalReleased)}
                    </p>
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-[#4A6580] uppercase">
                      Liquidated
                    </span>
                    <p className="text-[15px] font-semibold text-[#0D2135] tabular-nums mt-0.5">
                      {formatPhp(totalSpent)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      pushToast(
                        "Coming soon",
                        "Budget pool controls will be available in the next release.",
                        "info"
                      )
                    }
                    className="flex-1 py-2 px-3 rounded-[8px] bg-white hairline-border hover:bg-[#F4F2EA] text-[12px] font-semibold text-[#16324F] cursor-pointer"
                  >
                    {can.allocateBudget ? "Pool & Allocations" : "View budgets"}
                  </button>
                  <button
                    type="button"
                    className="flex-1 py-2 px-3 rounded-[8px] bg-[#E7D3A1] hover:bg-[#DFC484] text-[#0D2135] text-[12px] font-semibold cursor-pointer"
                  >
                    {can.approveReleases
                      ? `Review releases (${pendingReleases.length})`
                      : `Releases (${pendingReleases.length})`}
                  </button>
                </div>
              </section>

              {pendingReleases.length > 0 && (
                <section className="bg-white rounded-[16px] hairline-border p-5 overflow-hidden">
                  <div className="px-4 py-3 hairline-b flex items-center justify-between">
                    <h2 className="text-[15px] font-semibold text-[#0D2135]">
                      Pending release requests
                    </h2>
                    <span className="text-[11px] font-mono text-[#0D2135]">
                      {formatPhp(totalReleasePhp)}
                    </span>
                  </div>
                  <div className="divide-y divide-[rgba(22,50,79,0.08)]">
                    {pendingReleases.map((req) => {
                      const council = portal.councils.find((c) => c.id === req.councilId);
                      return (
                        <div
                          key={req.id}
                          className="py-3 flex items-center justify-between gap-4"
                        >
                          <div className="min-w-0">
                            <p className="text-[13px] font-medium text-[#0D2135]">
                              {req.purpose}
                            </p>
                            <p className="text-[11px] text-[#4A6580]">
                              {council?.shortName || req.councilId} ·
                              PHP {req.amount.toLocaleString("en-PH")}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleDecideRequest(req.id, "Approved")}
                              disabled={saving}
                              className="px-3 py-1.5 rounded-[8px] bg-[#EAF2EC] text-[#4F7A5A] text-[12px] font-semibold hover:bg-[#DFF0E8] cursor-pointer disabled:opacity-60"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleDecideRequest(
                                  req.id,
                                  "Declined",
                                  "Insufficient justification"
                                )}
                              disabled={saving}
                              className="px-3 py-1.5 rounded-[8px] bg-[#FBEAEA] text-[#A64545] text-[12px] font-semibold hover:bg-[#FDECEC] cursor-pointer disabled:opacity-60"
                            >
                              Decline
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </>
          ) : (
            <>
              <section className="bg-white rounded-[16px] hairline-border p-5 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between pb-3 hairline-b">
                    <div className="flex items-center gap-2">
                      <Wallet className="w-4 h-4 text-[#16324F]" />
                      <h2 className="text-[15px] font-semibold text-[#0D2135]">
                        Budget Overview
                      </h2>
                    </div>
                    <span className="text-[11px] text-[#4A6580]">
                      Internal General Fund
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 py-4 hairline-b text-center">
                    <div>
                      <span className="text-[11px] text-[#7D8EA1] uppercase font-semibold">
                        Allocated
                      </span>
                      <p className="text-[16px] font-semibold text-[#0D2135] mt-1 tabular-nums">
                        {formatPhp(councilBudget?.allocated || 0)}
                      </p>
                    </div>
                    <div className="hairline-r border-l border-[rgba(22,50,79,0.11)]">
                      <span className="text-[11px] text-[#7D8EA1] uppercase font-semibold">
                        Released
                      </span>
                      <p className="text-[16px] font-semibold text-[#0D2135] mt-1 tabular-nums">
                        {formatPhp(councilBudget?.released || 0)}
                      </p>
                    </div>
                    <div>
                      <span className="text-[11px] text-[#7D8EA1] uppercase font-semibold">
                        Spent
                      </span>
                      <p className="text-[16px] font-semibold text-[#0D2135] mt-1 tabular-nums">
                        {formatPhp(councilBudget?.spent || 0)}
                      </p>
                    </div>
                  </div>
                  <div className="py-4">
                    <div className="flex items-center justify-between text-[12px] mb-2">
                      <span className="text-[#4A6580]">Fiscal Utilization</span>
                      <span className="font-semibold text-[#0D2135] tabular-nums">
                        {councilBudget && councilBudget.allocated > 0
                          ? `${Math.round(
                              (councilBudget.spent / councilBudget.allocated) * 100
                            )}% Spent`
                          : "0%"}
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-[#F4F2EA] rounded-full overflow-hidden flex">
                      <div
                        className="h-full bg-[#16324F]"
                        style={{
                          width: councilBudget && councilBudget.allocated
                            ? (councilBudget.spent / councilBudget.allocated) * 100
                            : 0,
                        }}
                      />
                      <div
                        className="h-full bg-[#E7D3A1]"
                        style={{
                          width: councilBudget && councilBudget.allocated
                            ? Math.max(
                                0,
                                (councilBudget.released - councilBudget.spent) /
                                  councilBudget.allocated
                              ) * 100
                            : 0,
                        }}
                      />
                    </div>
                    <div className="flex items-center gap-4 mt-2.5 text-[11px] text-[#4A6580] flex-wrap">
                      <span>Liquidated: {formatPhp(councilBudget?.spent || 0)}</span>
                      <span>
                        In-Hand:{" "}
                        {formatPhp(
                          Math.max(
                            0,
                            (councilBudget?.released || 0) -
                              (councilBudget?.spent || 0)
                          )
                        )}
                      </span>
                      <span>
                        Awaiting Release:{" "}
                        {formatPhp(
                          Math.max(
                            0,
                            (councilBudget?.allocated || 0) -
                              (councilBudget?.released || 0)
                          )
                        )}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="pt-3 hairline-t flex items-center justify-between">
                  <div>
                    <span className="text-[11px] text-[#7D8EA1] uppercase font-semibold">
                      Remaining Balance
                    </span>
                    <p className="font-serif-title text-[20px] font-semibold text-[#0D2135] tabular-nums">
                      {formatPhp(remaining)}
                    </p>
                  </div>
                  {can.requestBudgetRelease && (
                    <button
                      type="button"
                      onClick={() => setReqOpen(true)}
                      className="px-3.5 py-1.5 rounded-[8px] bg-[#FAFAF7] hairline-border text-[12px] font-semibold text-[#16324F] hover:bg-[#F4F2EA] cursor-pointer"
                    >
                      Request release
                    </button>
                  )}
                </div>
              </section>

              <section className="bg-white rounded-[16px] hairline-border p-5 overflow-hidden">
                <div className="px-4 py-3 hairline-b flex items-center justify-between">
                  <h2 className="text-[15px] font-semibold text-[#0D2135]">
                    Release requests
                  </h2>
                  {can.requestBudgetRelease && (
                    <button
                      type="button"
                      onClick={() => setReqOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#E7D3A1] hover:bg-[#DFC484] text-[#0D2135] text-[12px] font-semibold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>New request</span>
                    </button>
                  )}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[#F4F2EA]/70 text-[#4A6580] text-[11px] font-semibold uppercase tracking-wider hairline-b">
                        <th className="py-2.5 px-4">Purpose</th>
                        <th className="py-2.5 px-4">Council</th>
                        <th className="py-2.5 px-4">Amount</th>
                        <th className="py-2.5 px-4 text-center">Status</th>
                        <th className="py-2.5 px-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[rgba(22,50,79,0.08)] text-[13px]">
                      {requests.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-8 px-4 text-center text-[#7D8EA1] text-[13px]">
                            No budget release requests yet.
                          </td>
                        </tr>
                      ) : (
                        requests.map((req) => {
                          const council = portal.councils.find((c) => c.id === req.councilId);
                          return (
                            <tr key={req.id} className="hover:bg-[#FAFAF7] transition-colors">
                              <td className="py-3 px-4">
                                <p className="font-medium text-[#0D2135]">{req.purpose}</p>
                              </td>
                              <td className="py-3 px-4 text-[#4A6580]">
                                {council?.shortName || req.councilId}
                              </td>
                              <td className="py-3 px-4 text-[#4A6580] tabular-nums">
                                PHP {req.amount.toLocaleString("en-PH")}
                              </td>
                              <td className="py-3 px-4 text-center">
                                <StatusPill status={req.status} />
                              </td>
                              <td className="py-3 px-4 text-right">
                                {can.approveReleases &&
                                (req.status === "Pending" || req.status === "In Review") ? (
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => handleDecideRequest(req.id, "Approved")}
                                      disabled={saving}
                                      className="px-2.5 py-1 rounded-[6px] bg-[#EAF2EC] text-[#4F7A5A] text-[11px] font-semibold hover:bg-[#DFF0E8] cursor-pointer disabled:opacity-60"
                                    >
                                      Approve
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleDecideRequest(
                                          req.id,
                                          "Declined",
                                          "Review required"
                                        )}
                                      disabled={saving}
                                      className="px-2.5 py-1 rounded-[6px] bg-[#FBEAEA] text-[#A64545] text-[11px] font-semibold hover:bg-[#FDECEC] cursor-pointer disabled:opacity-60"
                                    >
                                      Decline
                                    </button>
                                  </div>
                                ) : (
                                  <span className="text-[11px] text-[#7D8EA1]">
                                    {req.status === "Approved" ? "Approved" : "Decided"}
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </>
      ) : null}

      {activeTab === "councils" && (
        <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
          <div className="px-5 py-3.5 hairline-b flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-[#0D2135]">
              Council allocations
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FAFAF7] text-[#4A6580] text-[11px] font-semibold uppercase tracking-wider hairline-b">
                  <th className="py-3 px-4">Council</th>
                  <th className="py-3 px-4 text-right">Allocated</th>
                  <th className="py-3 px-4 text-right">Released</th>
                  <th className="py-3 px-4 text-right">Spent</th>
                  <th className="py-3 px-4 text-right">Remaining</th>
                  <th className="py-3 px-4">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[rgba(22,50,79,0.08)] text-[13px]">
                {portal.councils.filter((c) => c.type === "lsg").map((council) => {
                  const b = budgets.find((budget) => budget.councilId === council.id);
                  const allocated = b?.allocated || 0;
                  const released = b?.released || 0;
                  const spent = b?.spent || 0;
                  const rem = Math.max(0, allocated - spent);
                  return (
                    <tr key={council.id} className="hover:bg-[#FAFAF7] transition-colors">
                      <td className="py-3.5 px-4">
                        <p className="font-medium text-[#0D2135]">{council.name}</p>
                        <p className="text-[11px] text-[#7D8EA1]">{council.campus}</p>
                      </td>
                      <td className="py-3.5 px-4 text-right tabular-nums">
                        {formatPhp(allocated)}
                      </td>
                      <td className="py-3.5 px-4 text-right tabular-nums">
                        {formatPhp(released)}
                      </td>
                      <td className="py-3.5 px-4 text-right tabular-nums">
                        {formatPhp(spent)}
                      </td>
                      <td className="py-3.5 px-4 text-right tabular-nums font-semibold">
                        {formatPhp(rem)}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        {isUsg && can.allocateBudget && !isReadOnlyView && (
                          <button
                            type="button"
                            className="px-3 py-1 rounded-[8px] bg-[#F4F2EA] hover:bg-[#EAE7DC] text-[12px] font-semibold text-[#16324F] cursor-pointer"
                            onClick={() =>
                              pushToast(
                                "Coming soon",
                                "Allocation editor will be available in the next release.",
                                "info"
                              )
                            }
                          >
                            Allocate
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {reqOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#0D2135]/40"
            onClick={() => setReqOpen(false)}
          />
          <div className="relative z-10 w-full max-w-md bg-white rounded-[16px] hairline-border p-6">
            <h3 className="font-serif-title text-[20px] font-semibold text-[#0D2135]">
              Request budget release
            </h3>
            <p className="text-[13px] text-[#4A6580] mt-1">
              Request fund disbursement from your council allocation.
            </p>
            <form onSubmit={handleRequestRelease} className="mt-4 space-y-3">
              <div>
                <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">
                  Amount (PHP)
                </label>
                <input
                  type="number"
                  min={0}
                  step={100}
                  value={reqAmount}
                  onChange={(e) => setReqAmount(e.target.value)}
                  placeholder="15000"
                  className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px] tabular-nums"
                  required
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">
                  Purpose *
                </label>
                <input
                  type="text"
                  value={reqPurpose}
                  onChange={(e) => setReqPurpose(e.target.value)}
                  placeholder="e.g., Quarterly office supplies"
                  className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px]"
                  required
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">
                  Related event (optional)
                </label>
                <select
                  value={reqEvent}
                  onChange={(e) => setReqEvent(e.target.value)}
                  className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px]"
                >
                  <option value="">None</option>
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setReqOpen(false)}
                  className="px-4 py-2 rounded-[8px] bg-[#F4F2EA] text-[12px] font-medium text-[#16324F] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold hover:bg-[#0D2135] cursor-pointer disabled:opacity-60"
                >
                  {saving ? "Submitting…" : "Submit request"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};