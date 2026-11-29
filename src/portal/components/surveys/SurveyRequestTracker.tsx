import React from "react";
import { BadgeCheck, Eye, Gavel, Send, X } from "lucide-react";

type NodeState = "done" | "current" | "pending" | "failed";
type Node = { key: string; label: string; icon: React.ComponentType<{ className?: string }>; state: NodeState; at?: string | null; detail?: string };

export type RequestTrackerData = {
  status?: string | null;
  createdAt?: string | null;
  reviewStartedAt?: string | null;
  decisionStartedAt?: string | null;
  decidedAt?: string | null;
  decisionNote?: string | null;
};

function when(value?: string | null): string {
  if (!value) return "";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function build(data: RequestTrackerData, perspective: "lsg" | "usg"): Node[] {
  const s = String(data.status ?? "").toLowerCase();
  const review = Boolean(data.reviewStartedAt) || ["under_review", "under_decision", "approved", "denied"].includes(s);
  const decision = Boolean(data.decisionStartedAt) || ["under_decision", "approved", "denied"].includes(s);
  const decided = s === "approved" || s === "denied";
  const denied = s === "denied";
  return [
    { key: "sent", label: perspective === "usg" ? "Submitted" : "Requested", icon: Send, state: "done", at: data.createdAt, detail: perspective === "usg" ? "Request received from the council" : "Sent to USG" },
    { key: "review", label: perspective === "usg" ? "Checking" : "Under review", icon: Eye, state: review ? (decision || decided ? "done" : "current") : "pending", at: data.reviewStartedAt, detail: review ? (decision || decided ? "Checked" : perspective === "usg" ? "You are checking this" : "USG is checking") : "Waiting for USG" },
    { key: "decision", label: "Decision making", icon: Gavel, state: decided ? "done" : decision ? "current" : "pending", at: data.decisionStartedAt, detail: decided ? "Decision recorded" : decision ? "Deciding now" : "Not started" },
    { key: "result", label: denied ? (perspective === "usg" ? "You denied" : "Denied") : decided ? (perspective === "usg" ? "You approved" : "Approved") : "Decision", icon: denied ? X : BadgeCheck, state: decided ? (denied ? "failed" : "done") : "pending", at: data.decidedAt, detail: decided ? (denied ? data.decisionNote ? "Reason given — revise and resubmit" : "See the reason" : "Approved — you can create the survey") : "Pending" },
  ];
}

function tone(state: NodeState) {
  if (state === "done") return { dot: "bg-[#16324F] border-[#16324F] text-white", icon: "text-white", label: "text-[#0D2135]", line: "bg-[#16324F]" };
  if (state === "current") return { dot: "bg-[#FBF3DE] border-[#A8822F] text-[#A8822F] ring-4 ring-[#F1E4C3]", icon: "text-[#A8822F]", label: "text-[#0D2135]", line: "bg-gradient-to-b from-[#A8822F] to-[rgba(22,50,79,0.15)]" };
  if (state === "failed") return { dot: "bg-[#A64545] border-[#A64545] text-white", icon: "text-white", label: "text-[#A64545]", line: "bg-[#A64545]" };
  return { dot: "bg-white border-[rgba(22,50,79,0.2)] text-[#9AA8B6]", icon: "text-[#9AA8B6]", label: "text-[#7D8EA1]", line: "bg-[rgba(22,50,79,0.15)]" };
}

export const SurveyRequestTracker: React.FC<{ data: RequestTrackerData; perspective?: "lsg" | "usg"; className?: string }> = ({ data, perspective = "lsg", className }) => {
  const nodes = build(data, perspective);
  return (
    <ol className={className}>
      {nodes.map((node, i) => {
        const t = tone(node.state);
        const Icon = node.icon;
        return (
          <li key={node.key} className="relative flex gap-3 pb-4 last:pb-0">
            {i < nodes.length - 1 && <span className={`absolute left-[13px] top-7 bottom-0 w-[2px] ${tone(nodes[i + 1].state).line}`} />}
            <span className={`relative z-10 shrink-0 w-7 h-7 rounded-full border flex items-center justify-center ${t.dot} ${node.state === "current" ? "animate-pulse" : ""}`}>
              <Icon className={`w-3.5 h-3.5 ${t.icon}`} />
            </span>
            <span className="min-w-0 pt-0.5">
              <span className={`block text-[12px] font-semibold ${t.label}`}>{node.label}</span>
              <span className="block text-[11px] text-[#7D8EA1]">{node.detail}{node.at ? ` · ${when(node.at)}` : ""}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
};

