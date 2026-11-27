import React from "react";
import { Check, Clock, AlertCircle, XCircle, FileText } from "lucide-react";

interface TimelineEntry {
  id: string;
  status: string;
  step?: number;
  stepLabel?: string;
  action?: string;
  actorId: string;
  actorName: string;
  note: string;
  timestamp: string;
}

function formatTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-PH", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

const STATUS_STYLE: Record<string, { bg: string; text: string; dot: string }> = {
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
};

export const Timeline: React.FC<{ entries: TimelineEntry[] }> = ({ entries }) => {
  if (entries.length === 0) return null;

  return (
    <div className="space-y-3">
      {entries.map((entry) => {
        const style = STATUS_STYLE[entry.status] || STATUS_STYLE.Received;
        return (
          <div key={entry.id} className="flex gap-3">
            <div className="flex flex-col items-center">
              <div className="w-2 h-2 rounded-full shrink-0 mt-0.5">
                <div className={`w-full h-full rounded-full ${style.dot}`} />
              </div>
              <div className="w-0.5 h-full shrink-0 bg-[rgba(22,50,79,0.1)]" />
            </div>
            <div className="flex flex-col">
              <p className="text-[12px] font-medium text-[#0D2135]">
                {entry.action}
              </p>
              <p className="text-[11px] text-[#4A6580] mt-0.5">
                {entry.note}
              </p>
              <div className="flex items-center gap-1.5 mt-1">
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${style.bg} ${style.text}`}>
                  <span className={`w-1 h-1 rounded-full shrink-0 ${style.dot}`} />
                  {entry.status}
                </span>
                {entry.stepLabel && (
                  <span className="text-[10px] text-[#7D8EA1]">
                    {entry.stepLabel}
                  </span>
                )}
                <span className="text-[10px] text-[#7D8EA1]">
                  {formatTimestamp(entry.timestamp)}
                </span>
              </div>
              {entry.actorName && (
                <p className="text-[10px] text-[#7D8EA1] mt-0.5">
                  by {entry.actorName}
                </p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};