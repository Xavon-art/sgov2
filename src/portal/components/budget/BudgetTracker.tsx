import React from "react";
import { Check, ClipboardCheck, Eye, FileText, X } from "lucide-react";
import { formatDate, formatPhp } from "./budgetUtils";

export type BudgetTrackerInput = {
  status: string;
  createdAt?: string | null;
  requestedTotal?: number | null;
  approvedTotal?: number | null;
};

type TrackerState = "done" | "current" | "pending" | "failed";

function steps(budget: BudgetTrackerInput): Array<{
  label: string;
  detail: string;
  at?: string;
  state: TrackerState;
}> {
  const status = budget.status;
  const approved = status === "approved";
  const returned = status === "returned";
  const rejected = status === "rejected" || status === "declined";
  const decided = approved || returned || rejected;

  return [
    {
      label: "Filed",
      detail: "Request sent to USG",
      at: budget.createdAt ?? undefined,
      state: "done",
    },
    {
      label: "USG review",
      detail: decided ? "Reviewed by the university office" : "Waiting for USG to review",
      state: decided ? "done" : "current",
    },
    {
      label: "Decision",
      detail: decided ? "Decision recorded" : "Not yet decided",
      state: decided ? "done" : "pending",
    },
    {
      label: approved ? "Approved" : returned ? "Revision requested" : rejected ? "Rejected" : "Result",
      detail: approved
        ? `Approved ${formatPhp(budget.approvedTotal ?? budget.requestedTotal)}`
        : returned
          ? "USG asked for changes — file a new request"
          : rejected
            ? "This request was not approved"
            : "Waiting for the decision",
      state: approved ? "done" : rejected ? "failed" : returned ? "current" : "pending",
    },
  ];
}

/** Same vertical tracker used by Submissions, rewritten for budget decisions. */
export const BudgetTracker: React.FC<{ budget: BudgetTrackerInput }> = ({ budget }) => {
  const icons = [FileText, Eye, ClipboardCheck, Check];
  return (
    <ol className="relative">
      {steps(budget).map((node, index, all) => {
        const Icon = node.state === "failed" ? X : icons[index] ?? Check;
        const dot =
          node.state === "done"
            ? "bg-[#16324F] border-[#16324F] text-white"
            : node.state === "current"
              ? "bg-[#FBF3DE] border-[#A8822F] text-[#A8822F] ring-4 ring-[#F1E4C3]"
              : node.state === "failed"
                ? "bg-[#A64545] border-[#A64545] text-white"
                : "bg-white border-[rgba(22,50,79,0.2)] text-[#9AA8B6]";
        const line =
          node.state === "done"
            ? "bg-[#16324F]"
            : node.state === "failed"
              ? "bg-[#A64545]"
              : "bg-[rgba(22,50,79,0.15)]";
        const isLast = index === all.length - 1;
        return (
          <li key={node.label} className="relative flex gap-3 pb-4 last:pb-0">
            {!isLast && (
              <span aria-hidden className={`absolute left-[13px] top-7 bottom-0 w-[2px] ${line}`} />
            )}
            <span
              className={`relative z-10 shrink-0 w-7 h-7 rounded-full border flex items-center justify-center ${dot} ${
                node.state === "current" ? "animate-pulse" : ""
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
            </span>
            <span className="min-w-0 pt-0.5">
              <span
                className={`block text-[12px] font-semibold ${
                  node.state === "failed" ? "text-[#A64545]" : "text-[#0D2135]"
                }`}
              >
                {node.label}
              </span>
              <span className="block text-[11px] text-[#7D8EA1]">
                {node.detail}
                {node.at ? ` · ${formatDate(node.at)}` : ""}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
};

/** Horizontal version used inside feed cards, mirroring the Submissions feed. */
export const BudgetTrackerCompact: React.FC<{
  budget: BudgetTrackerInput;
  className?: string;
}> = ({ budget, className }) => {
  const nodes = steps(budget);
  const icons = [FileText, Eye, ClipboardCheck, Check];
  const active = nodes.find((node) => node.state === "current") ?? nodes[nodes.length - 1];
  const ActiveIcon = active.state === "failed" ? X : icons[nodes.indexOf(active)] ?? Check;
  const activeTone =
    active.state === "failed"
      ? "text-[#A64545]"
      : active.state === "current"
        ? "text-[#A8822F]"
        : "text-[#16324F]";

  return (
    <span className={`inline-flex flex-wrap items-center gap-2 ${className ?? ""}`}>
      <span className="inline-flex items-center">
        {nodes.map((node, index) => {
          const dot =
            node.state === "done"
              ? "bg-[#16324F] border-[#16324F] text-white"
              : node.state === "current"
                ? "bg-[#FBF3DE] border-[#A8822F] text-[#A8822F]"
                : node.state === "failed"
                  ? "bg-[#A64545] border-[#A64545] text-white"
                  : "bg-white border-[rgba(22,50,79,0.2)] text-[#9AA8B6]";
          const line =
            node.state === "done"
              ? "bg-[#16324F]"
              : node.state === "failed"
                ? "bg-[#A64545]"
                : "bg-[rgba(22,50,79,0.15)]";
          const Icon = node.state === "failed" ? X : icons[index] ?? Check;
          return (
            <span key={node.label} className="inline-flex items-center">
              <span
                title={`${node.label}${node.detail ? ` — ${node.detail}` : ""}`}
                className={`flex h-[18px] w-[18px] items-center justify-center rounded-full border ${dot}`}
              >
                <Icon className="h-2.5 w-2.5" />
              </span>
              {index < nodes.length - 1 && <span className={`h-[2px] w-4 ${line}`} />}
            </span>
          );
        })}
      </span>
      <span className={`inline-flex items-center gap-1 text-[11px] font-semibold ${activeTone}`}>
        <ActiveIcon className="h-3 w-3" />
        {active.label}
        {active.detail ? <span className="font-normal text-[#7D8EA1]">· {active.detail}</span> : null}
      </span>
    </span>
  );
};
