import React from "react";

export interface SummaryMetric {
  label: string;
  value: string | number;
  sublabel?: string;
  accent?: "default" | "brass" | "success" | "danger";
  progressPct?: number;
}

export const SummaryStrip: React.FC<{ items: SummaryMetric[]; caption?: string }> = ({
  items,
  caption,
}) => {
  return (
    <section className="flex flex-col gap-1.5">
      <div className="w-full bg-white rounded-[16px] hairline-border p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[rgba(22,50,79,0.1)]">
        {items.map((item, idx) => {
          const valColor =
            item.accent === "brass"
              ? "text-[#A8822F]"
              : item.accent === "success"
                ? "text-[#4F7A5A]"
                : item.accent === "danger"
                  ? "text-[#A64545]"
                  : "text-[#0D2135]";
          return (
            <div
              key={item.label}
              className={`flex flex-col px-4 py-2 sm:py-0 ${idx === 0 ? "sm:pl-1" : ""} ${
                idx === items.length - 1 ? "sm:pr-1" : ""
              }`}
            >
              <span className="text-[11px] font-semibold text-[#4A6580] uppercase tracking-wider">
                {item.label}
              </span>
              <div className="flex items-baseline gap-2 mt-1">
                <span
                  className={`font-serif-title text-[26px] leading-[34px] font-semibold tabular-nums ${valColor}`}
                >
                  {item.value}
                </span>
              </div>
              {typeof item.progressPct === "number" && (
                <div className="w-full bg-[#F4F2EA] h-1.5 rounded-full overflow-hidden mt-2">
                  <div
                    className="bg-[#16324F] h-full rounded-full transition-all"
                    style={{ width: `${Math.min(100, Math.max(0, item.progressPct))}%` }}
                  />
                </div>
              )}
              {item.sublabel && (
                <span className="text-[11px] text-[#7D8EA1] font-medium mt-1">
                  {item.sublabel}
                </span>
              )}
            </div>
          );
        })}
      </div>
      {caption && <p className="text-[11px] text-[#7D8EA1] px-1">{caption}</p>}
    </section>
  );
};
