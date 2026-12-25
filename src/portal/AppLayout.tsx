import React, { useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { usePortal, useScope } from "./PortalContext";
import { Sidebar } from "./ui/Sidebar";
import { TopBar } from "./ui/TopBar";
import { ToastContainer } from "./ui/Toast";
import { AiAssistant } from "./ui/AiAssistant";
import { AccountLockScreen } from "./components/AccountLockScreen";
import ShaderField from "../components/fx/ShaderField";
import { FloatingField, type FloatingChip } from "../components/fx/FloatingField";

const TITLE_MAP: Array<[string, string]> = [
  ["/app/overview", "Overview"],
  ["/app/inbox", "Inbox Messenger"],
  ["/app/government-structure/new", "Create Government Structure"],
  ["/app/government-structure/", "Government Structure"],
  ["/app/government-structure", "Government Structure"],
  ["/app/submissions/new", "New submission"],
  ["/app/submissions/", "Edit submission"],
  ["/app/submissions", "Submissions"],
  ["/app/requirements", "Requirements"],
  ["/app/verification/", "Review submission"],
  ["/app/verification", "Verification & Feedback"],
  ["/app/status-tracking", "Status Tracking"],
  ["/app/reports", "Reports"],
  ["/app/budget/requests/", "Release Request Review"],
  ["/app/budget", "Budget"],
  ["/app/events", "Events"],
  ["/app/admin/compliance", "Compliance"],
  ["/app/admin/alerts", "Alerts"],
  ["/app/admin/councils", "Council Management"],
  ["/app/admin/audit-log", "Audit Log"],
];

export interface AppOutletContext {
  globalSearch: string;
}

const AMBIENT_CHIPS: FloatingChip[] = [
  {
    id: "ambient-budget",
    label: "Budget",
    sub: "Live overview",
    left: 7,
    top: 22,
    depth: 0.45,
    drift: "soft",
    duration: 18,
    delay: -3,
    scale: 0.82,
    tone: "paper",
    delayIn: 0.35,
  },
  {
    id: "ambient-events",
    label: "Events",
    sub: "Council calendar",
    left: 88,
    top: 58,
    depth: 0.4,
    drift: "wide",
    duration: 22,
    delay: -8,
    scale: 0.78,
    tone: "brass",
    delayIn: 0.5,
  },
  {
    id: "ambient-reviews",
    label: "Reviews",
    sub: "Approval queue",
    left: 12,
    top: 82,
    depth: 0.35,
    drift: "soft",
    duration: 20,
    delay: -12,
    scale: 0.76,
    tone: "paper",
    delayIn: 0.65,
  },
];

export const AppLayout: React.FC = () => {
  const { user, loading, error, signedOut, triggerRefresh, lock } = usePortal();
  const { isUsg, isReadOnlyView } = useScope();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState("");

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--color-canvas)] flex items-center justify-center">
        <p className="text-[13px] text-[var(--color-ink-soft)]">Opening your workspace…</p>
      </div>
    );
  }

  if (signedOut || (!user.id && !error)) {
    return <Navigate to="/login" replace />;
  }

  if (!user.id) {
    return (
      <div className="min-h-screen bg-[var(--color-canvas)] flex flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="text-[13px] text-[var(--color-ink-soft)]">
          {error ?? "We could not refresh your workspace."}
        </p>
        <button
          type="button"
          onClick={triggerRefresh}
          className="px-4 py-2 rounded-[8px] bg-[var(--color-brass)] text-white text-[12px] font-semibold cursor-pointer"
        >
          Try again
        </button>
      </div>
    );
  }

  if (lock) {
    return <AccountLockScreen />;
  }

  if (location.pathname.startsWith("/app/admin") && !isUsg) {
    return <Navigate to="/app/overview" replace />;
  }

  const matchedTitle =
    TITLE_MAP.find(([prefix]) => location.pathname.startsWith(prefix))?.[1] ?? "SmartGov";

  return (
    <div className="min-h-screen bg-[var(--color-canvas)] text-[var(--color-ink)]">
      <Sidebar mobileOpen={mobileOpen} onCloseMobile={() => setMobileOpen(false)} />
      <TopBar
        title={matchedTitle}
        searchQuery={globalSearch}
        onSearchChange={setGlobalSearch}
        onOpenMobileMenu={() => setMobileOpen(true)}
      />
      <main className={`relative lg:pl-60 ${isReadOnlyView ? "pt-28" : "pt-16"} min-h-screen`}>
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden no-print">
          <ShaderField strength={0.22} scale={1.15} speed={0.012} interactive={false} />
          <FloatingField chips={AMBIENT_CHIPS} range={10} hideBelow="lg" className="opacity-35" />
        </div>
        <div className="relative z-10 max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <div key={location.pathname} data-tour="page-content" className="fade-in">
            <Outlet context={{ globalSearch } satisfies AppOutletContext} />
          </div>
        </div>
      </main>
      <ToastContainer />
      <AiAssistant key={location.pathname} />
    </div>
  );
};
