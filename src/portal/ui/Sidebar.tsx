import React from "react";
import { NavLink } from "react-router-dom";
import {
  Activity,
  BellRing,
  Building2,
  Calendar,
  CheckSquare,
  ClipboardCheck,
  ClipboardList,
  FileBarChart2,
  FilePlus2,
  History,
  LayoutDashboard,
  MessageSquare,
  Network,
  Scale,
  UserRound,
  Wallet,
  X,
} from "lucide-react";
import { useAuth, useScope } from "../PortalContext";

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const PRIMARY_LINKS = [
  { to: "/app/overview", label: "Overview", icon: LayoutDashboard },
  { to: "/app/inbox", label: "Inbox", icon: MessageSquare },
  { to: "/app/government-structure", label: "Gov. Structure", icon: Network },
  { to: "/app/submissions", label: "Submissions", icon: FilePlus2 },
  { to: "/app/requirements", label: "Requirements", icon: ClipboardList },
  { to: "/app/verification", label: "Verification & Feedback", icon: CheckSquare },
  { to: "/app/surveys", label: "Surveys", icon: ClipboardCheck },
  { to: "/app/status-tracking", label: "Status Tracking", icon: Activity },
  { to: "/app/reports", label: "Reports", icon: FileBarChart2 },
  { to: "/app/budget", label: "Budget", icon: Wallet },
  { to: "/app/events", label: "Events", icon: Calendar },
  { to: "/app/profile", label: "Profile", icon: UserRound },
];

const ADMIN_LINKS = [
  { to: "/app/admin/compliance", label: "Compliance", icon: Scale },
  { to: "/app/admin/alerts", label: "Alerts", icon: BellRing },
  { to: "/app/admin/councils", label: "Council Management", icon: Building2 },
  { to: "/app/admin/audit-log", label: "Audit Log", icon: History },
];

export const SmartGovCrest: React.FC<{ className?: string }> = ({
  className = "w-8 h-8",
}) => (
  <svg
    viewBox="0 0 36 36"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M18 3L5 8.5V17.5C5 25.3 10.5 31.8 18 33.5C25.5 31.8 31 25.3 31 17.5V8.5L18 3Z"
      fill="var(--color-ink)"
    />
    <path
      d="M18 5.4L7.5 9.9V17.4C7.5 23.9 12 29.4 18 31C24 29.4 28.5 23.9 28.5 17.4V9.9L18 5.4Z"
      stroke="var(--color-brass)"
      strokeWidth="1.4"
    />
    <path
      d="M13 18.2L16.3 21.4L23.2 14.3"
      stroke="var(--color-brass-soft)"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const Sidebar: React.FC<SidebarProps> = ({ mobileOpen, onCloseMobile }) => {
  const { isUsg, isUnitary, isAdmin, scopeLabel, roleBadge, can } = useScope();
  const { unreadCount, user } = useAuth();
  // Unitary founding admins need Council Management too: it hosts the officer
  // invite form (position + permissions) and the pending invite directory.
  const adminLinks = ADMIN_LINKS.map((item) =>
    isUnitary && item.to === "/app/admin/councils"
      ? { ...item, label: "Officers & Invites" }
      : item,
  );

  // Invited central officers share the same workspace but only see modules
  // granted on their invitation (None / Read / Read-Write).
  const scopedCentral = isUnitary && isUsg && !isAdmin;
  const moduleGrants = can.moduleGrants ?? [];
  const hasModule = (...modules: string[]) =>
    !scopedCentral ||
    modules.some((m) => moduleGrants.includes(m + ".read") || moduleGrants.includes(m + ".write"));
  const visibleNav = PRIMARY_LINKS.filter((item) => {
    if (!scopedCentral) return true;
    if (item.to.startsWith("/app/budget")) return hasModule("budget");
    if (["/app/government-structure", "/app/reports"].includes(item.to)) return hasModule("org");
    if (
      ["/app/submissions", "/app/requirements", "/app/verification", "/app/status-tracking", "/app/surveys", "/app/events"].includes(item.to)
    ) return hasModule("submissions");
    return true;
  });
  const visibleAdmin = adminLinks.filter((item) => {
    if (!scopedCentral) return true;
    if (item.to === "/app/admin/councils") return hasModule("org") || can.manageUsers;
    return hasModule("org");
  });

  const navContent = (
    <aside className="w-60 h-full bg-[var(--color-canvas-sunk)] hairline-r flex flex-col justify-between overflow-y-auto">
      <div className="flex flex-col">
        <div className="p-4 hairline-b">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <SmartGovCrest className="w-8 h-8 shrink-0" />
              <div className="flex flex-col">
                <span className="font-serif-title text-[19px] font-semibold text-[var(--color-ink-deep)] leading-none">
                  SmartGov
                </span>
                <span className="text-[10px] font-semibold text-[var(--color-ink-soft)] uppercase tracking-wider mt-1">
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation"
              className="lg:hidden p-1 rounded text-[var(--color-ink-soft)] hover:text-[var(--color-ink-deep)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="mt-3.5 pt-3 hairline-t">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--color-brass-soft)]/45 text-[var(--color-ink-deep)]">
                {roleBadge}
              </span>
              <span className="text-[11px] font-medium text-[var(--color-ink-muted)]">A.Y. 2026</span>
            </div>
            <p className="text-[12px] font-medium text-[var(--color-ink-soft)] mt-2">
              {isUnitary ? "Student Council" : scopeLabel}
            </p>
          </div>
        </div>

        <nav className="px-2.5 py-3 flex flex-col gap-0.5" aria-label="Main navigation">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={onCloseMobile}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 px-2.5 py-2 rounded-[8px] text-[13px] transition-colors ${
                    isActive
                      ? "bg-[var(--color-brass-soft)]/45 text-[var(--color-ink-deep)] font-semibold"
                      : "text-[var(--color-ink-soft)] hover:bg-[var(--color-ink)]/5 hover:text-[var(--color-ink-deep)] font-medium"
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="flex-1 truncate">{item.label}</span>
                {item.to === "/app/inbox" && unreadCount > 0 && (
                  <span className="px-1.5 py-0.5 min-w-[18px] text-center rounded-full bg-[var(--color-ink)] text-white text-[10px] font-semibold tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </NavLink>
            );
          })}

          {isUsg && (
            <>
              <div className="my-2.5 hairline-t" />
              <div className="px-2.5 pb-1">
                <span className="text-[10px] font-semibold text-[var(--color-ink-muted)] uppercase tracking-wider">
                  Administration
                </span>
              </div>
              {visibleAdmin.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={onCloseMobile}
                    className={({ isActive }) =>
                      `flex items-center gap-2.5 px-2.5 py-2 rounded-[8px] text-[13px] transition-colors ${
                        isActive
                          ? "bg-[var(--color-brass-soft)]/45 text-[var(--color-ink-deep)] font-semibold"
                          : "text-[var(--color-ink-soft)] hover:bg-[var(--color-ink)]/5 hover:text-[var(--color-ink-deep)] font-medium"
                      }`
                    }
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </>
          )}
        </nav>
      </div>

      <div className="p-3.5 hairline-t bg-[var(--color-canvas-sunk)]/60">
        <NavLink
          to="/app/profile"
          onClick={onCloseMobile}
          className="mb-3 flex items-center gap-2.5 rounded-[10px] px-1 py-1 hover:bg-[var(--color-ink)]/5 transition-colors"
        >
          <div className="relative h-8 w-8 rounded-full bg-[var(--color-ink)] text-[var(--color-brass-soft)] flex items-center justify-center text-[10px] font-semibold overflow-hidden ring-1 ring-[var(--primary-color)]/30 shrink-0">
            <span>{(user?.name ?? "U").trim().slice(0, 2).toUpperCase()}</span>
            {(user?.profilePicture || user?.avatarPath) ? (
              <img
                src={`/api/profile/avatar?v=${encodeURIComponent((user.profilePicture || user.avatarPath) as string)}`}
                alt={user?.name ?? "Profile"}
                className="absolute inset-0 h-full w-full object-cover"
                onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
              />
            ) : null}
          </div>
          <div className="min-w-0">
            <p className="text-[12px] font-semibold text-[var(--color-ink-deep)] truncate">{user?.name ?? "Profile"}</p>
            <p className="text-[10px] text-[var(--color-ink-muted)] truncate">{user?.title ?? ""}</p>
          </div>
        </NavLink>
        <div className="flex items-center justify-between text-[11px] text-[var(--color-ink-soft)]">
          <span className="font-medium">SmartGov Portal</span>
          <span className="text-[var(--color-ink-muted)]">
            {isUnitary ? "Central Governance" : "NEUST USG-LSG"}
          </span>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden lg:block fixed left-0 top-0 h-screen w-60 z-40 no-print">
        {navContent}
      </div>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden no-print">
          <div className="fixed inset-0 bg-[var(--color-ink-deep)]/40" onClick={onCloseMobile} />
          <div className="relative z-10 h-full w-60">{navContent}</div>
        </div>
      )}
    </>
  );
};
