import React from "react";
import { Sparkles } from "lucide-react";

interface AiBadgeProps {
  label?: string;
  compact?: boolean;
}

export const AiBadge: React.FC<AiBadgeProps> = ({ label = "AI Feature", compact = false }) => {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-[6px] bg-[#E7D3A1]/35 hairline-border text-[#A8822F] font-semibold uppercase tracking-wider shrink-0 ${
        compact ? "px-1.5 py-0.5 text-[9px] leading-none" : "px-2 py-0.5 text-[10px] leading-none"
      }`}
    >
      <Sparkles className={compact ? "w-2.5 h-2.5" : "w-3 h-3"} />
      <span>{label}</span>
    </span>
  );
};
