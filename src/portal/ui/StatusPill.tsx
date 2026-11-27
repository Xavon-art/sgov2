import React from "react";
import type { SubmissionStatus } from "../types";

export type PillVariant =
  | SubmissionStatus
  | "Overdue"
  | "On track"
  | "Needs follow-up"
  | "At risk"
  | "Pending"
  | "In Review"
  | "Declined";

const VARIANT_STYLES: Record<PillVariant, { bg: string; text: string; dot: string }> = {
  Draft: { bg: "bg-[#F1F3F5]", text: "text-[#4A5568]", dot: "bg-[#7D8EA1]" },
  Received: { bg: "bg-[#EAEFF5]", text: "text-[#4A6580]", dot: "bg-[#4A6580]" },
  "In Verification": {
    bg: "bg-[#E7D3A1]/35",
    text: "text-[#A8822F]",
    dot: "bg-[#A8822F]",
  },
  Approved: { bg: "bg-[#EAF2EC]", text: "text-[#4F7A5A]", dot: "bg-[#4F7A5A]" },
  "Revision Requested": {
    bg: "bg-[#F9EFE9]",
    text: "text-[#B8693A]",
    dot: "bg-[#B8693A]",
  },
  Rejected: { bg: "bg-[#FBEAEA]", text: "text-[#A64545]", dot: "bg-[#A64545]" },
  Overdue: { bg: "bg-[#FBEAEA]", text: "text-[#A64545]", dot: "bg-[#A64545]" },
  "On track": { bg: "bg-[#EAF2EC]", text: "text-[#4F7A5A]", dot: "bg-[#4F7A5A]" },
  "Needs follow-up": {
    bg: "bg-[#E7D3A1]/35",
    text: "text-[#A8822F]",
    dot: "bg-[#A8822F]",
  },
  "At risk": { bg: "bg-[#FBEAEA]", text: "text-[#A64545]", dot: "bg-[#A64545]" },
  Pending: { bg: "bg-[#EAEFF5]", text: "text-[#4A6580]", dot: "bg-[#4A6580]" },
  "In Review": {
    bg: "bg-[#E7D3A1]/35",
    text: "text-[#A8822F]",
    dot: "bg-[#A8822F]",
  },
  Declined: { bg: "bg-[#FBEAEA]", text: "text-[#A64545]", dot: "bg-[#A64545]" },
};

export const StatusPill: React.FC<{ status: PillVariant }> = ({ status }) => {
  const style = VARIANT_STYLES[status] ?? VARIANT_STYLES.Received;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${style.bg} ${style.text}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${style.dot}`} />
      <span>{status}</span>
    </span>
  );
};
