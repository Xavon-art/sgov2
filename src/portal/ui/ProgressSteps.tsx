import React from "react";
import { Check } from "lucide-react";
import type { SubmissionStatus } from "../types";

export const ProgressSteps: React.FC<{
  steps: string[];
  currentStep: number;
  onSelectStep?: (stepIndex: number) => void;
}> = ({ steps, currentStep, onSelectStep }) => {
  return (
    <div className="bg-white rounded-[16px] hairline-border p-4">
      <div
        className="grid gap-3"
        style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}
      >
        {steps.map((label, idx) => {
          const stepNum = idx + 1;
          const completed = stepNum < currentStep;
          const active = stepNum === currentStep;
          return (
            <button
              key={label}
              type="button"
              disabled={!onSelectStep}
              onClick={() => onSelectStep?.(stepNum)}
              className={`flex flex-col gap-1.5 text-left ${
                onSelectStep ? "cursor-pointer" : "cursor-default"
              }`}
            >
              <div className="flex items-center gap-2">
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-semibold ${
                    completed
                      ? "bg-[#4F7A5A] text-white"
                      : active
                        ? "bg-[#E7D3A1]/50 text-[#A8822F]"
                        : "bg-[#F4F2EA] text-[#7D8EA1]"
                  }`}
                >
                  {completed ? <Check className="w-3.5 h-3.5" /> : stepNum}
                </span>
                <span
                  className={`text-[12px] hidden sm:inline ${
                    active
                      ? "text-[#A8822F] font-semibold"
                      : completed
                        ? "text-[#0D2135] font-medium"
                        : "text-[#7D8EA1]"
                  }`}
                >
                  {label}
                </span>
              </div>
              <div
                className={`h-1 w-full rounded-full ${
                  completed ? "bg-[#4F7A5A]" : active ? "bg-[#A8822F]" : "bg-[#F4F2EA]"
                }`}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
};

export const SubmissionPathwayPills: React.FC<{ status: SubmissionStatus }> = ({ status }) => {
  if (status === "Approved") {
    return (
      <div className="inline-flex items-center gap-1 text-[11px] whitespace-nowrap">
        <span className="px-1.5 py-0.5 rounded bg-[#EAF2EC] text-[#4F7A5A] font-semibold">
          1. Recv
        </span>
        <span className="text-[#7D8EA1]">→</span>
        <span className="px-1.5 py-0.5 rounded bg-[#EAF2EC] text-[#4F7A5A] font-semibold">
          2. Verif
        </span>
        <span className="text-[#7D8EA1]">→</span>
        <span className="px-1.5 py-0.5 rounded bg-[#EAF2EC] text-[#4F7A5A] font-semibold">
          3. Done
        </span>
      </div>
    );
  }
  if (status === "Revision Requested" || status === "Rejected") {
    return (
      <div className="inline-flex items-center gap-1 text-[11px] whitespace-nowrap">
        <span className="px-1.5 py-0.5 rounded bg-[#EAF2EC] text-[#4F7A5A] font-semibold">
          1. Recv
        </span>
        <span className="text-[#7D8EA1]">→</span>
        <span
          className={`px-1.5 py-0.5 rounded font-semibold ${
            status === "Rejected"
              ? "bg-[#FBEAEA] text-[#A64545]"
              : "bg-[#F9EFE9] text-[#B8693A]"
          }`}
        >
          {status === "Rejected" ? "Rejected" : "Needs Action"}
        </span>
        <span className="text-[#7D8EA1]">→</span>
        <span className="px-1.5 py-0.5 rounded text-[#7D8EA1]">3. Apprv</span>
      </div>
    );
  }
  if (status === "In Verification") {
    return (
      <div className="inline-flex items-center gap-1 text-[11px] whitespace-nowrap">
        <span className="px-1.5 py-0.5 rounded bg-[#EAF2EC] text-[#4F7A5A] font-semibold">
          1. Recv
        </span>
        <span className="text-[#7D8EA1]">→</span>
        <span className="px-1.5 py-0.5 rounded bg-[#E7D3A1]/40 text-[#A8822F] font-semibold">
          2. Verif
        </span>
        <span className="text-[#7D8EA1]">→</span>
        <span className="px-1.5 py-0.5 rounded text-[#7D8EA1]">3. Apprv</span>
      </div>
    );
  }
  return (
    <div className="inline-flex items-center gap-1 text-[11px] whitespace-nowrap">
      <span className="px-1.5 py-0.5 rounded bg-[#EAEFF5] text-[#4A6580] font-semibold">
        {status === "Draft" ? "0. Draft" : "1. Recv"}
      </span>
      <span className="text-[#7D8EA1]">→</span>
      <span className="px-1.5 py-0.5 rounded text-[#7D8EA1]">2. Verif</span>
      <span className="text-[#7D8EA1]">→</span>
      <span className="px-1.5 py-0.5 rounded text-[#7D8EA1]">3. Apprv</span>
    </div>
  );
};
