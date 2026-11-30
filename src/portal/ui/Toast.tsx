import React from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { useAuth } from "../PortalContext";

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useAuth();

  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed top-20 right-6 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none no-print"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const Icon =
          toast.tone === "success"
            ? CheckCircle2
            : toast.tone === "error" || toast.tone === "warning"
              ? AlertCircle
              : Info;
        return (
          <div
            key={toast.id}
            className="pointer-events-auto bg-[var(--color-ink-deep)] text-white px-4 py-3 rounded-[10px] border border-[var(--color-brass)]/40 flex items-start justify-between gap-3"
          >
            <div className="flex items-start gap-2.5">
              <Icon className="w-4 h-4 text-[var(--color-brass-soft)] mt-0.5 shrink-0" />
              <div className="flex flex-col">
                <span className="text-[13px] font-semibold">{toast.title}</span>
                {toast.detail && (
                  <span className="text-[12px] text-[#D2E4FF] mt-0.5">{toast.detail}</span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="text-[#D2E4FF] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
