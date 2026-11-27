import React, { useCallback, useMemo } from "react";
import { Download, Printer } from "lucide-react";
import { useAuth, usePortal, useScope } from "../PortalContext";
import type { Submission } from "../types";
import { SummaryStrip } from "../components/ui/SummaryStrip";
import { StatusPill } from "../components/ui/StatusPill";

function formatPhp(n: number): string {
  return `₱${n.toLocaleString("en-PH")}`;
}

export const ReportsPage: React.FC = () => {
  const { pushToast } = useAuth();
  const portal = usePortal();
  const { councils, isUsg, isReadOnlyView, effectiveCouncilId, can } = useScope();

  const submissions = portal.submissions as Submission[];
  const budgets = portal.budgets as Array<{ id: string; councilId: string; allocated: number; released: number; spent: number; liquidationOverdueDays: number }>;
  const pool = portal.pool;
  const summary = portal.budgetSummary;

  const lsgCouncils = councils.filter((c: any) => c.type === "lsg");
  const scopeParam = isReadOnlyView ? effectiveCouncilId : undefined;

  const targetCouncils = useMemo(() => {
    if (isUsg && !isReadOnlyView) return lsgCouncils;
    return councils.filter((c: any) => c.id === (scopeParam || submissions[0]?.councilId || lsgCouncils[0]?.id || ""));
  }, [councils, isUsg, isReadOnlyView, scopeParam, submissions]);

  const handleExportCsv = () => {
    const header = ["Council", "Total Submissions", "Approved", "Approval Rate %", "Budget Allocated", "Budget Released", "Budget Spent", "Liquidation Overdue Days"].join(",");
    const rows = targetCouncils.map((c: any) => {
      const cSubs = submissions.filter((s: Submission) => s.councilId === c.id && s.status !== "Draft");
      const approved = cSubs.filter((s: Submission) => s.status === "Approved").length;
      const rate = cSubs.length > 0 ? Math.round((approved / cSubs.length) * 100) : 0;
      const bud = budgets.find((b: any) => b.councilId === c.id);
      return [
        `"${c.shortName}"`,
        cSubs.length,
        approved,
        `${rate}%`,
        formatPhp(bud?.allocated || 0),
        formatPhp(bud?.released || 0),
        formatPhp(bud?.spent || 0),
        bud?.liquidationOverdueDays || 0,
      ].join(",");
    });
    const blob = new Blob([header + "\n" + rows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `NEUST_SmartGov_Report_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    pushToast("Report exported", "CSV summary downloaded.", "success");
  };

  const handlePrint = () => {
    pushToast("Print", "Printing report preview...", "info");
    window.print();
  };

  const totalSubmissions = submissions.length;
  const approvedCount = submissions.filter((s) => s.status === "Approved").length;
  const totalAllocated = budgets.reduce((sum, b) => sum + b.allocated, 0);
  const totalReleased = budgets.reduce((sum, b) => sum + b.released, 0);
  const totalSpent = budgets.reduce((sum, b) => sum + b.spent, 0);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">Executive Reports</h1>
          <p className="text-[13px] text-[#4A6580] mt-1">University-wide analytics, CSV export, and print reports.</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#16324F] hover:bg-[#F4F2EA] cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Export CSV</span>
          </button>
          {can.exportUniversityReport && (
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[8px] bg-[#F4F2EA] text-[#16324F] text-[12px] font-semibold hover:bg-[#EAE7DC] cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Print</span>
            </button>
          )}
        </div>
      </div>

      <SummaryStrip
        items={[
          { label: "Total Submissions", value: totalSubmissions, sublabel: "All councils", accent: "default" },
          { label: "Approved", value: approvedCount, sublabel: "Resolutions & proposals", accent: "success" },
          { label: "Total Allocated", value: formatPhp(totalAllocated), sublabel: "University budget pool", accent: "brass" },
          { label: "Total Released", value: formatPhp(totalReleased), sublabel: "Disbursed to councils", progressPct: totalAllocated > 0 ? (totalReleased / totalAllocated) * 100 : 0 },
        ]}
        caption="Showing consolidated university-wide data."
      />

      <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
        <div className="px-5 py-3.5 hairline-b flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-[15px] font-semibold text-[#0D2135]">Council Compliance Summary</h2>
          </div>
          {can.exportUniversityReport && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-3 py-1.5 rounded-[8px] bg-[#16324F] hover:bg-[#0D2135] text-white text-[12px] font-semibold cursor-pointer"
            >
              Export CSV
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#FAFAF7] text-[#4A6580] text-[11px] font-semibold uppercase tracking-wider hairline-b">
                <th className="py-3 px-4">Council</th>
                <th className="py-3 px-4 text-right">Submissions</th>
                <th className="py-3 px-4 text-right">Approved</th>
                <th className="py-3 px-4 text-right">Approval Rate</th>
                <th className="py-3 px-4 text-right">Allocated</th>
                <th className="py-3 px-4 text-right">Released</th>
                <th className="py-3 px-4 text-right">Spent</th>
                <th className="py-3 px-4">Overdue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgba(22,50,79,0.08)] text-[13px]">
              {targetCouncils.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 px-4 text-center text-[#7D8EA1] text-[13px]">
                    No council data available.
                  </td>
                </tr>
              ) : (
                targetCouncils.map((c: any) => {
                  const cSubs = submissions.filter((s: Submission) => s.councilId === c.id && s.status !== "Draft");
                  const approved = cSubs.filter((s: Submission) => s.status === "Approved").length;
                  const rate = cSubs.length > 0 ? Math.round((approved / cSubs.length) * 100) : 0;
                  const bud = budgets.find((b: any) => b.councilId === c.id);
                  const overdue = bud && bud.liquidationOverdueDays >= 7 ? 1 : 0;
                  return (
                    <tr key={c.id} className="hover:bg-[#FAFAF7] transition-colors">
                      <td className="py-3.5 px-4">
                        <p className="font-medium text-[#0D2135]">{c.name}</p>
                        <p className="text-[11px] text-[#7D8EA1]">{c.campus}</p>
                      </td>
                      <td className="py-3.5 px-4 text-right tabular-nums">{cSubs.length}</td>
                      <td className="py-3.5 px-4 text-right tabular-nums">{approved}</td>
                      <td className="py-3.5 px-4 text-right tabular-nums">{rate}%</td>
                      <td className="py-3.5 px-4 text-right tabular-nums">{formatPhp(bud?.allocated || 0)}</td>
                      <td className="py-3.5 px-4 text-right tabular-nums">{formatPhp(bud?.released || 0)}</td>
                      <td className="py-3.5 px-4 text-right tabular-nums">{formatPhp(bud?.spent || 0)}</td>
                      <td className="py-3.5 px-4 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${overdue > 0 ? "bg-[#FBEAEA] text-[#A64545]" : "bg-[#EAF2EC] text-[#4F7A5A]"}`}>
                          {overdue > 0 ? "Overdue" : "Clear"}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};