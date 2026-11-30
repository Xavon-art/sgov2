import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { ChevronLeft, ChevronRight, CircleHelp, X } from "lucide-react";
import { buildTourSteps, type TourRole } from "../tour/steps";

type Progress = {
  completed: Record<string, string>;
  dismissed: Record<string, string>;
};

type TourLauncherProps = {
  role?: TourRole;
  variant?: "portal" | "landing";
};

const EMPTY_PROGRESS: Progress = { completed: {}, dismissed: {} };
const KEY = /^[a-z0-9][a-z0-9-]{0,79}$/;

function recordOf(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const output: Record<string, string> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (KEY.test(key) && typeof item === "string") output[key] = item;
  }
  return output;
}

function progressOf(data: unknown): Progress {
  const payload = data as { completed?: unknown; dismissed?: unknown } | null;
  return {
    completed: recordOf(payload?.completed),
    dismissed: recordOf(payload?.dismissed),
  };
}

export function TourLauncher({ role = "usg", variant = "portal" }: TourLauncherProps) {
  const { pathname } = useLocation();
  const steps = useMemo(() => buildTourSteps(role, pathname), [role, pathname]);
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [progress, setProgress] = useState<Progress>(EMPTY_PROGRESS);
  const [loading, setLoading] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    setOpen(false);
    setIndex(0);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    void fetch("/api/tour/progress", { cache: "no-store" })
      .then((res) => res.json().catch(() => ({ ok: false })))
      .then((data) => {
        if (cancelled || !data?.ok) return;
        const next = progressOf(data);
        setProgress(next);
        const first = steps.findIndex(
          (step) => !next.completed[step.id] && !next.dismissed[step.id],
        );
        setIndex(first >= 0 ? first : 0);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, steps]);

  useEffect(() => {
    if (!open) return;
    const step = steps[index];
    if (!step) return;
    const target = document.querySelector<HTMLElement>(`[data-tour="${step.anchor}"]`);
    if (!target) return;

    target.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
    const previous = {
      outline: target.style.outline,
      outlineOffset: target.style.outlineOffset,
      boxShadow: target.style.boxShadow,
    };
    target.style.outline = "3px solid var(--color-brass, #C9A24B)";
    target.style.outlineOffset = "4px";
    target.style.boxShadow = "0 0 0 6px rgba(201, 162, 75, 0.18)";
    return () => {
      target.style.outline = previous.outline;
      target.style.outlineOffset = previous.outlineOffset;
      target.style.boxShadow = previous.boxShadow;
    };
  }, [open, steps, index]);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusables = () =>
      Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );
    const timer = window.setTimeout(() => focusables()[0]?.focus(), 0);

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", onKeyDown);
      previousFocus?.focus();
    };
  }, [open, close]);

  const persist = useCallback((next: Progress) => {
    void fetch("/api/tour/progress", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...next, sidebarCollapsed: false }),
    }).catch(() => {
      // Progress stays in memory when the API is unavailable; the tour still works.
    });
  }, []);

  const step = steps[index];

  function complete() {
    if (!step) return;
    const stamp = new Date().toISOString();
    const next: Progress = {
      completed: { ...progress.completed, [step.id]: stamp },
      dismissed: progress.dismissed,
    };
    setProgress(next);
    persist(next);
    if (index + 1 >= steps.length) close();
    else setIndex(index + 1);
  }

  function skip() {
    const stamp = new Date().toISOString();
    const dismissed = { ...progress.dismissed };
    for (const remaining of steps.slice(index)) dismissed[remaining.id] = stamp;
    const next: Progress = { completed: progress.completed, dismissed };
    setProgress(next);
    persist(next);
    close();
  }

  const buttonClass =
    variant === "landing"
      ? "absolute right-4 top-20 z-20 grid h-11 w-11 place-items-center rounded-full border border-line-strong/70 bg-paper/80 text-ink-soft backdrop-blur-md hover:text-ink cursor-pointer no-print"
      : "grid h-11 w-11 shrink-0 place-items-center rounded-[8px] text-[var(--color-ink-soft)] hover:text-[var(--color-ink-deep)] hover:bg-[var(--color-canvas-sunk)] cursor-pointer no-print";

  const panelClass =
    variant === "landing"
      ? "border border-line-strong/70 bg-paper text-ink"
      : "hairline-border bg-white text-[var(--color-ink)]";

  const titleClass = variant === "landing" ? "text-ink-deep" : "text-[var(--color-ink-deep)]";
  const mutedClass = variant === "landing" ? "text-muted" : "text-[var(--color-ink-soft)]";
  const quietClass = variant === "landing" ? "text-faint" : "text-[var(--color-ink-muted)]";

  return (
    <>
      <button
        type="button"
        aria-label="Take the SmartGov tour"
        title="Take the SmartGov tour"
        onClick={() => setOpen(true)}
        className={buttonClass}
      >
        <CircleHelp className="h-5 w-5" aria-hidden />
      </button>

      {open ? (
        <div className="pointer-events-none fixed inset-0 z-[70] flex items-end justify-center px-4 pb-20 sm:items-center sm:pb-0 no-print">
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="smartgov-tour-title"
            aria-describedby="smartgov-tour-body"
            className={`pointer-events-auto w-full max-w-md rounded-[16px] p-5 shadow-2xl ${panelClass}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className={`text-[10px] font-semibold uppercase tracking-[0.14em] ${quietClass}`}>
                  Guided tour
                </p>
                <h2 id="smartgov-tour-title" className={`mt-1 text-[16px] font-semibold ${titleClass}`}>
                  {step?.title ?? "SmartGov tour"}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close tour"
                onClick={close}
                className={`grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-black/5 cursor-pointer ${mutedClass}`}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p id="smartgov-tour-body" aria-live="polite" className={`mt-3 text-[13px] leading-relaxed ${mutedClass}`}>
              {loading
                ? "Loading your progress…"
                : (step?.body ?? "This page is ready. Use the navigation to explore.")}
            </p>

            <div className={`mt-4 flex items-center justify-between text-[11px] ${quietClass}`}>
              <span>
                Step {Math.min(index + 1, steps.length)} of {steps.length}
              </span>
              <button type="button" onClick={skip} className="font-semibold underline underline-offset-4 cursor-pointer">
                Skip
              </button>
            </div>

            <div className="mt-4 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setIndex((value) => Math.max(0, value - 1))}
                disabled={index === 0 || loading}
                className={`inline-flex h-11 items-center gap-1.5 rounded-[8px] px-3 text-[12px] font-semibold disabled:opacity-40 cursor-pointer ${mutedClass}`}
              >
                <ChevronLeft className="h-4 w-4" />
                Back
              </button>
              <button
                type="button"
                onClick={complete}
                disabled={loading || !step}
                className="inline-flex h-11 items-center gap-1.5 rounded-[8px] bg-[var(--color-ink)] px-4 text-[12px] font-semibold text-white hover:bg-[var(--color-ink-deep)] cursor-pointer disabled:opacity-50"
              >
                {index + 1 >= steps.length ? "Finish" : "Next"}
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
