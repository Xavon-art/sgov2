import React, { useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { usePortal, useScope } from "./PortalContext";
import { Sidebar } from "./ui/Sidebar";
import { TopBar } from "./ui/TopBar";
import { ToastContainer } from "./ui/Toast";
import { AiAssistant } from "./ui/AiAssistant";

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

export const AppLayout: React.FC = () => {
  const { user, loading } = usePortal();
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

  if (!user.id) {
    return <Navigate to="/login" replace />;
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
      <main className={`lg:pl-60 ${isReadOnlyView ? "pt-28" : "pt-16"} min-h-screen`}>
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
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
