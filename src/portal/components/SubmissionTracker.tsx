import React from "react";
import { BadgeCheck, Eye, FileText, Gavel, Upload, X } from "lucide-react";

/**
 * Shipment-style progress tracker for one council's submission.
 *
 * Steps mirror the review pipeline in the database:
 * Posted -> Turned in -> Under review -> Decision making -> Approved / Rejected.
 * Each node is checked once the step has happened, the active node pulses, and
 * the remaining nodes stay muted.
 */
export type TrackerData = {
  status?: string | null;
  postedAt?: string | null;
  submittedAt?: string | null;
  reviewStartedAt?: string | null;
  decisionStartedAt?: string | null;
  decisionAt?: string | null;
  closedAt?: string | null;
  closed?: boolean;
  note?: string | null;
};

type NodeState = "done" | "current" | "pending" | "failed";

type Node = {
  key: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  state: NodeState;
  at?: string | null;
  detail?: string;
};

const DAY = 86_400_000;

function when(value?: string | null): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function shortTime(value?: string | null): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function span(from?: string | null, to?: string | null): string {
  if (!from) return "";
  const a = new Date(from).getTime();
  const b = to ? new Date(to).getTime() : Date.now();
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return "";
  const mins = Math.floor((b - a) / 60_000);
  if (mins < 1) return "under a minute";
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  const rest = mins % 60;
  if (hours < 24) return rest ? `${hours}h ${rest}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  const leftover = hours % 24;
  return leftover ? `${days}d ${leftover}h` : `${days}d`;
}

/** Builds the five pipeline nodes with their state and timing detail. */
export function buildNodes(data: TrackerData): Node[] {
  const status = String(data.status ?? "").toLowerCase();
  const turnedIn = Boolean(data.submittedAt) || ["submitted", "under_review", "under_decision", "approved", "rejected", "denied"].includes(status);
  const inReview = Boolean(data.reviewStartedAt) || ["under_review", "under_decision", "approved", "rejected", "denied"].includes(status);
  const inDecision = Boolean(data.decisionStartedAt) || ["under_decision", "approved", "rejected", "denied"].includes(status);
  const denied = status === "denied" || status === "rejected";
  const decided = status === "approved" || denied;

  const turnInDetail = turnedIn
    ? span(data.submittedAt, data.reviewStartedAt) && inReview
      ? `waited ${span(data.submittedAt, data.reviewStartedAt)}`
      : span(data.submittedAt)
        ? `waiting ${span(data.submittedAt)}`
        : ""
    : data.closed
      ? "Closed — no turn-in accepted"
      : "Waiting for your turn-in";

  const reviewDetail = inReview
    ? inDecision
      ? `reviewed in ${span(data.reviewStartedAt, data.decisionStartedAt)}`
      : `reviewing for ${span(data.reviewStartedAt)}`
    : turnedIn
      ? "Waiting for USG to start"
      : "Not started";

  const decisionDetail = inDecision
    ? decided
      ? `decided in ${span(data.decisionStartedAt, data.decisionAt)}`
      : `deciding for ${span(data.decisionStartedAt)}`
    : inReview
      ? "Waiting for USG to decide"
      : "Not started";

  const finalDetail = decided
    ? denied
      ? data.note
        ? "Rejected — fix the files and turn in again"
        : "Rejected — see USG note"
      : "Approved — requirements complete"
    : inDecision
      ? "Waiting for the decision"
      : "Pending";

  return [
    {
      key: "posted",
      label: "Posted",
      icon: FileText,
      state: "done",
      at: data.postedAt ?? null,
      detail: "",
    },
    {
      key: "submitted",
      label: "Turned in",
      icon: Upload,
      state: turnedIn ? "done" : data.closed ? "pending" : "current",
      at: data.submittedAt ?? null,
      detail: turnInDetail,
    },
    {
      key: "review",
      label: "Under review",
      icon: Eye,
      state: inReview ? (inDecision || decided ? "done" : "current") : "pending",
      at: data.reviewStartedAt ?? null,
      detail: reviewDetail,
    },
    {
      key: "decision",
      label: "Decision making",
      icon: Gavel,
      state: decided ? "done" : inDecision ? "current" : "pending",
      at: data.decisionStartedAt ?? null,
      detail: decisionDetail,
    },
    {
      key: "result",
      label: denied ? "Rejected" : decided ? "Approved" : "Decision",
      icon: denied ? X : BadgeCheck,
      state: decided ? (denied ? "failed" : "done") : "pending",
      at: data.decisionAt ?? null,
      detail: finalDetail,
    },
  ];
}

/** USG view: the council already turned in, so the steps are the review work. */
export function buildUsgNodes(data: TrackerData): Node[] {
  const status = String(data.status ?? "").toLowerCase();
  const turnedIn = Boolean(data.submittedAt) || ["submitted", "under_review", "under_decision", "approved", "rejected", "denied"].includes(status);
  const checked = Boolean(data.reviewStartedAt) || ["under_review", "under_decision", "approved", "rejected", "denied"].includes(status);
  const inDecision = Boolean(data.decisionStartedAt) || ["under_decision", "approved", "rejected", "denied"].includes(status);
  const denied = status === "denied" || status === "rejected";
  const decided = status === "approved" || denied;

  return [
    {
      key: "submitted",
      label: "Turned in",
      icon: Upload,
      state: turnedIn ? "done" : data.closed ? "pending" : "current",
      at: data.submittedAt ?? null,
      detail: turnedIn
        ? "Files received from the council"
        : data.closed
          ? "Post closed — nothing was turned in"
          : "Waiting for the council to turn in",
    },
    {
      key: "checking",
      label: "Review",
      icon: Eye,
      state: checked ? (inDecision || decided ? "done" : "current") : "pending",
      at: data.reviewStartedAt ?? null,
      detail: checked
        ? inDecision || decided
          ? `Reviewed in ${span(data.reviewStartedAt, data.decisionStartedAt ?? data.decisionAt)}`
          : `You have been reviewing for ${span(data.reviewStartedAt)}`
        : turnedIn
          ? "Waiting for your review"
          : "Not started",
    },
    {
      key: "decision",
      label: "Decision making",
      icon: Gavel,
      state: decided ? "done" : inDecision ? "current" : "pending",
      at: data.decisionStartedAt ?? null,
      detail: decided
        ? "Your decision is recorded"
        : inDecision
          ? `You have been deciding for ${span(data.decisionStartedAt)}`
          : checked
            ? "Waiting for your decision"
            : "Not started",
    },
    {
      key: "result",
      label: denied ? "You rejected" : decided ? "You approved" : "Your decision",
      icon: denied ? X : BadgeCheck,
      state: decided ? (denied ? "failed" : "done") : "pending",
      at: data.decisionAt ?? null,
      detail: decided
        ? denied
          ? "The council can fix the files and resubmit"
          : "Requirements marked complete"
        : "No decision yet",
    },
  ];
}

function nodeClasses(state: NodeState): { dot: string; icon: string; label: string } {
  if (state === "done") {
    return {
      dot: "bg-[#16324F] border-[#16324F] text-white",
      icon: "text-white",
      label: "text-[#0D2135]",
    };
  }
  if (state === "current") {
    return {
      dot: "bg-[#FBF3DE] border-[#A8822F] text-[#A8822F] ring-4 ring-[#F1E4C3]",
      icon: "text-[#A8822F]",
      label: "text-[#0D2135]",
    };
  }
  if (state === "failed") {
    return {
      dot: "bg-[#A64545] border-[#A64545] text-white",
      icon: "text-white",
      label: "text-[#A64545]",
    };
  }
  return {
    dot: "bg-white border-[rgba(22,50,79,0.2)] text-[#9AA8B6]",
    icon: "text-[#9AA8B6]",
    label: "text-[#7D8EA1]",
  };
}

function lineClass(state: NodeState): string {
  if (state === "done") return "bg-[#16324F]";
  if (state === "failed") return "bg-[#A64545]";
  if (state === "current") return "bg-gradient-to-b from-[#A8822F] to-[rgba(22,50,79,0.15)]";
  return "bg-[rgba(22,50,79,0.15)]";
}

/** Full vertical timeline, used on the assignment and review pages. */
export const SubmissionTracker: React.FC<{
  data: TrackerData;
  perspective?: "lsg" | "usg";
  className?: string;
}> = ({ data, perspective = "lsg", className }) => {
  const nodes = perspective === "usg" ? buildUsgNodes(data) : buildNodes(data);
  return (
    <ol className={`relative ${className ?? ""}`}>
      {nodes.map((node, index) => {
        const tone = nodeClasses(node.state);
        const Icon = node.icon;
        const isLast = index === nodes.length - 1;
        return (
          <li key={node.key} className="relative flex gap-3 pb-4 last:pb-0">
            {!isLast && (
              <span
                aria-hidden
                className={`absolute left-[13px] top-7 bottom-0 w-[2px] ${lineClass(nodes[index + 1].state)}`}
              />
            )}
            <span
              className={`relative z-10 shrink-0 w-7 h-7 rounded-full border flex items-center justify-center ${tone.dot} ${
                node.state === "current" ? "animate-pulse" : ""
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${tone.icon}`} />
            </span>
            <span className="min-w-0 pt-0.5">
              <span className={`block text-[12px] font-semibold ${tone.label}`}>{node.label}</span>
              <span className="block text-[11px] text-[#7D8EA1]">
                {node.detail}
                {node.at ? `${node.detail ? " · " : ""}${shortTime(node.at)}` : ""}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
};

/** Horizontal mini timeline for dense rows (Requirements list, USG feed). */
export const SubmissionTrackerCompact: React.FC<{
  data: TrackerData;
  perspective?: "lsg" | "usg";
  className?: string;
}> = ({ data, perspective = "lsg", className }) => {
  const nodes = perspective === "usg" ? buildUsgNodes(data) : buildNodes(data);
  const active = nodes.find((n) => n.state === "current") ?? nodes[nodes.length - 1];
  const tone = nodeClasses(active.state);
  const Icon = active.icon;
  return (
    <span className={`inline-flex items-center gap-2 ${className ?? ""}`}>
      <span className="inline-flex items-center">
        {nodes.map((node, index) => {
          const nodeTone = nodeClasses(node.state);
          const NodeIcon = node.icon;
          return (
            <span key={node.key} className="inline-flex items-center">
              <span
                title={`${node.label}${node.detail ? ` — ${node.detail}` : ""}`}
                className={`w-[18px] h-[18px] rounded-full border flex items-center justify-center ${nodeTone.dot}`}
              >
                <NodeIcon className={`w-2.5 h-2.5 ${nodeTone.icon}`} />
              </span>
              {index < nodes.length - 1 && (
                <span className={`w-4 h-[2px] ${lineClass(nodes[index + 1].state)}`} />
              )}
            </span>
          );
        })}
      </span>
      <span className={`inline-flex items-center gap-1 text-[11px] font-semibold ${tone.label}`}>
        <Icon className={`w-3 h-3 ${tone.icon}`} />
        {active.label}
        {active.detail ? <span className="font-normal text-[#7D8EA1]">· {active.detail}</span> : null}
      </span>
    </span>
  );
};

export { when as trackerWhen, DAY as TRACKER_DAY };
