import React from "react";
import { BadgeCheck, CheckCircle2, ClipboardList, RotateCcw } from "lucide-react";
import {
  liquidationStage,
  stageLabel,
  when,
  type LiquidationRow,
  type LiquidationStage,
} from "./liquidationUtils";

type Node = {
  key: string;
  label: string;
  detail: string;
  state: "done" | "current" | "pending" | "failed";
  icon: React.ComponentType<{ className?: string }>;
};

const icons = {
  assigned: ClipboardList,
  turned_in: CheckCircle2,
  graded: BadgeCheck,
  returned: RotateCcw,
};

function nodes(row: LiquidationRow): Node[] {
  const stage = liquidationStage(row);
  const submitted = stage !== "assigned" || Boolean(row.submittedAt);
  const decided = stage === "graded" || stage === "returned";
  const rejected = row.status === "rejected";
  const returned = row.status === "returned";
  return [
    {
      key: "assigned",
      label: "Assigned",
      detail: when(row.createdAt),
      state: "done",
      icon: icons.assigned,
    },
    {
      key: "turned_in",
      label: "Turned in",
      detail: submitted ? when(row.submittedAt ?? row.decidedAt ?? row.createdAt) : "Not yet",
      state: submitted ? "done" : stage === "assigned" ? "current" : "pending",
      icon: icons.turned_in,
    },
    {
      key: "graded",
      label: returned ? "Returned" : rejected ? "Rejected" : "Graded",
      detail: decided
        ? when(row.decidedAt)
        : rejected
          ? "Not approved"
          : returned
            ? "Revision needed"
            : "Waiting for USG",
      state: rejected ? "failed" : returned ? "failed" : decided ? "done" : submitted ? "current" : "pending",
      icon: rejected || returned ? icons.returned : icons.graded,
    },
  ];
}

function dotClass(state: Node["state"]): string {
  if (state === "done") return "bg-[#16324F] border-[#16324F] text-white";
  if (state === "current") return "bg-[#FBF3DE] border-[#A8822F] text-[#A8822F] ring-4 ring-[#F1E4C3]";
  if (state === "failed") return "bg-[#A64545] border-[#A64545] text-white";
  return "bg-white border-[rgba(22,50,79,0.2)] text-[#9AA8B6]";
}

function lineClass(state: Node["state"]): string {
  if (state === "done") return "bg-[#16324F]";
  if (state === "failed") return "bg-[#A64545]";
  if (state === "current") return "bg-[#E7D3A1]";
  return "bg-[rgba(22,50,79,0.15)]";
}

/** Horizontal tracker that mirrors Classroom's Assigned → Turned in → Graded. */
export const LiquidationTracker: React.FC<{
  row: LiquidationRow;
  className?: string;
}> = ({ row, className }) => {
  const all = nodes(row);
  const active = all.find((n) => n.state === "current") ?? all[all.length - 1];
  const ActiveIcon = active.icon;
  const activeTone =
    active.state === "failed"
      ? "text-[#A64545]"
      : active.state === "current"
        ? "text-[#A8822F]"
        : "text-[#16324F]";
  return (
    <span className={`inline-flex flex-wrap items-center gap-2 ${className ?? ""}`}>
      <span className="inline-flex items-center">
        {all.map((node, index) => {
          const Icon = node.icon;
          return (
            <span key={node.key} className="inline-flex items-center">
              <span
                title={`${node.label} — ${node.detail}`}
                className={`flex h-[18px] w-[18px] items-center justify-center rounded-full border ${dotClass(
                  node.state,
                )}`}
              >
                <Icon className="h-2.5 w-2.5" />
              </span>
              {index < all.length - 1 && (
                <span className={`h-[2px] w-5 ${lineClass(all[index + 1].state)}`} />
              )}
            </span>
          );
        })}
      </span>
      <span className={`inline-flex items-center gap-1 text-[11px] font-semibold ${activeTone}`}>
        <ActiveIcon className="h-3 w-3" />
        {active.label}
        <span className="font-normal text-[#7D8EA1]">· {active.detail}</span>
      </span>
    </span>
  );
};

/** Larger version for the detail page: three labelled steps with dates. */
export const LiquidationTrackerFull: React.FC<{ row: LiquidationRow }> = ({ row }) => {
  const all = nodes(row);
  return (
    <ol className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      {all.map((node, index) => {
        const Icon = node.icon;
        const state = node.state;
        return (
          <li
            key={node.key}
            className={`flex items-start gap-2 rounded-[10px] border px-3 py-2.5 ${
              state === "failed"
                ? "border-[#A64545]/25 bg-[#FBEAEA]/60"
                : state === "done"
                  ? "border-[#16324F]/15 bg-[#F4F7FA]"
                  : state === "current"
                    ? "border-[#E7D3A1] bg-[#FBF7EC]"
                    : "border-[rgba(22,50,79,0.10)] bg-[#FAFAF7]"
            }`}
          >
            <span
              className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border ${dotClass(
                state,
              )}`}
            >
              <Icon className="h-3.5 w-3.5" />
            </span>
            <span className="min-w-0">
              <span
                className={`block text-[12px] font-semibold ${
                  state === "failed" ? "text-[#A64545]" : "text-[#0D2135]"
                }`}
              >
                {index + 1}. {node.label}
              </span>
              <span className="block text-[10px] text-[#7D8EA1]">{node.detail}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
};

export const stageBadgeClass = (stage: LiquidationStage, status?: string): string => {
  if (status === "rejected") return "bg-[#FBEAEA] text-[#A64545]";
  if (stage === "graded") return "bg-[#EAF2EC] text-[#4F7A5A]";
  if (stage === "turned_in") return "bg-[#E8EFF7] text-[#3C5D7E]";
  if (stage === "returned") return "bg-[#F7EFD8] text-[#7A5B15]";
  return "bg-[#F4F2EA] text-[#7D8EA1]";
};

export const stageBadgeText = (row: LiquidationRow): string => {
  const stage = liquidationStage(row);
  if (row.status === "approved") return `${stageLabel(stage)} · Approved`;
  if (row.status === "rejected") return `${stageLabel(stage)} · Rejected`;
  return stageLabel(stage);
};
