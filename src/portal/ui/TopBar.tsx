import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Bell,
  ChevronDown,
  Eye,
  LogOut,
  Menu,
  Search,
  Trash2,
  User as UserIcon,
} from "lucide-react";
import { useAuth, useScope } from "../PortalContext";
import { initials } from "@/lib/utils";
import { resolveNotificationHref } from "@/lib/notification-links";
import { PALETTES, type Palette } from "../theme";
import { TourLauncher } from "./TourOverlay";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";

const SWATCH: Record<Palette, string> = {
  navy: "#16324f",
  slate: "#1f7a75",
  forest: "#b8862f",
  plum: "#c08a55",
};

interface TopBarProps {
  title: string;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onOpenMobileMenu: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  title,
  searchQuery,
  onSearchChange,
  onOpenMobileMenu,
}) => {
  const navigate = useNavigate();
  const {
    user,
    notifications,
    unreadCount,
    markNotificationRead,
    markAllNotificationsRead,
    clearAllNotifications,
    palette,
    setPalette,
    pushToast,
    signOut,
  } = useAuth();
  const { isUsg, isUnitary, isReadOnlyView, viewedCouncil, setViewingCouncilId } = useScope();

  const [notifOpen, setNotifOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const notifRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!notifOpen && !menuOpen) return;

    const closeOnOutsideClick = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (notifOpen && notifRef.current && !notifRef.current.contains(target)) {
        setNotifOpen(false);
      }
      if (menuOpen && menuRef.current && !menuRef.current.contains(target)) {
        setMenuOpen(false);
      }
    };

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setNotifOpen(false);
        setMenuOpen(false);
      }
    };

    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [notifOpen, menuOpen]);

  const handleSignOut = async () => {
    await signOut();
    navigate("/login", { replace: true });
  };

  return (
    <>
      <header className="fixed top-0 left-0 lg:left-60 right-0 h-16 bg-[var(--color-canvas)]/95 backdrop-blur hairline-b z-30 px-4 lg:px-7 flex items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className="lg:hidden p-1.5 rounded-[8px] text-[var(--color-ink)] hover:bg-[var(--color-canvas-sunk)] cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>

          <h2 className="font-serif-title text-[19px] font-semibold text-[var(--color-ink-deep)] truncate hidden sm:block">
            {title}
          </h2>

          <div className="relative flex-1 max-w-md ml-0 sm:ml-3">
            <Search className="w-4 h-4 text-[var(--color-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder="Search submissions, ref codes, files..."
              className="w-full pl-9 pr-3 py-1.5 rounded-[8px] bg-white hairline-border text-[13px] text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)]"
            />
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="relative" ref={notifRef}>
            <button
              type="button"
              onClick={() => {
                setNotifOpen((open) => !open);
                setMenuOpen(false);
              }}
              aria-label="Notifications"
              className="relative p-2 rounded-[8px] text-[var(--color-ink-soft)] hover:text-[var(--color-ink-deep)] hover:bg-[var(--color-canvas-sunk)] cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--color-brass-deep)] text-white text-[10px] font-semibold flex items-center justify-center tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 mt-2 w-80 bg-white rounded-[16px] hairline-border overflow-hidden z-50">
                <div className="px-4 py-2.5 bg-[var(--color-canvas-sunk)] hairline-b flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-[var(--color-ink-deep)]">
                    Notifications ({unreadCount} unread)
                  </span>
                  <div className="flex items-center gap-3">
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        disabled={clearing}
                        onClick={() => void markAllNotificationsRead()}
                        className="text-[11px] font-semibold text-[var(--color-brass-deep)] hover:underline cursor-pointer disabled:opacity-50"
                      >
                        Mark all read
                      </button>
                    )}
                    {notifications.length > 0 && (
                      <button
                        type="button"
                        disabled={clearing}
                        onClick={() => setConfirmClear(true)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#A64545] hover:underline cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3 h-3" />
                        Clear all
                      </button>
                    )}
                  </div>
                </div>
                <div className="max-h-80 overflow-y-auto divide-y divide-[rgba(22,50,79,0.08)]">
                  {notifications.length === 0 ? (
                    <p className="p-4 text-[12px] text-[var(--color-ink-muted)] text-center">
                      No notifications yet.
                    </p>
                  ) : (
                    notifications.slice(0, 12).map((item) => {
                      const isRead = Boolean(item.readAt);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={async () => {
                            if (!isRead) await markNotificationRead(item.id);
                            setNotifOpen(false);
                            navigate(resolveNotificationHref(item.href));
                          }}
                          className={`w-full text-left px-4 py-3 hover:bg-[var(--color-canvas)] transition-colors cursor-pointer ${
                            isRead ? "opacity-75" : "bg-[var(--color-brass-soft)]/15"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-[12px] font-semibold text-[var(--color-ink-deep)]">
                              {item.title}
                            </span>
                            {!isRead && (
                              <span className="w-2 h-2 rounded-full bg-[var(--color-brass-deep)] mt-1 shrink-0" />
                            )}
                          </div>
                          <p className="text-[12px] text-[var(--color-ink-soft)] mt-0.5 line-clamp-2">
                            {item.body ?? ""}
                          </p>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          <TourLauncher role={isUnitary ? "central" : isUsg ? "usg" : "lsg"} />

          <div className="h-5 w-px bg-[rgba(22,50,79,0.12)]" />

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => {
                setMenuOpen((open) => !open);
                setNotifOpen(false);
              }}
              className="flex items-center gap-2 px-2 py-1 rounded-[8px] hover:bg-[var(--color-canvas-sunk)] cursor-pointer"
            >
              <div className="w-7 h-7 rounded-full bg-[var(--color-ink)] text-[var(--color-brass-soft)] flex items-center justify-center text-[11px] font-semibold">
                {initials(user?.name ?? "")}
              </div>
              <div className="hidden md:flex flex-col text-left">
                <span className="text-[12px] font-semibold text-[var(--color-ink-deep)] leading-none">
                  {user?.name}
                </span>
                <span className="text-[11px] text-[var(--color-ink-soft)] leading-none mt-1">
                  {user?.title}
                </span>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-[var(--color-ink-muted)]" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 mt-2 w-64 bg-white rounded-[16px] hairline-border overflow-hidden z-50">
                <div className="px-4 py-3 bg-[var(--color-canvas-sunk)] hairline-b">
                  <div className="flex items-center gap-2 text-[var(--color-ink-deep)]">
                    <UserIcon className="w-4 h-4 text-[var(--color-ink-soft)]" />
                    <span className="text-[13px] font-semibold">{user?.name}</span>
                  </div>
                  <p className="text-[11px] text-[var(--color-ink-soft)] mt-0.5">{user?.email}</p>
                  <p className="text-[11px] text-[var(--color-ink-muted)] mt-0.5">{user?.title}</p>
                </div>
                <div className="p-1.5 flex flex-col gap-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      navigate("/app/profile");
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-[8px] text-[12px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-canvas-sunk)] cursor-pointer text-left"
                  >
                    <UserIcon className="w-3.5 h-3.5" />
                    <span>Your profile</span>
                  </button>
                  <div role="radiogroup" aria-label="Dashboard palette" className="px-3 py-2 hairline-b">
                    <p className="text-[11px] font-semibold text-[var(--color-ink-soft)]">Dashboard palette</p>
                    <div className="mt-2 flex items-center gap-2">
                      {PALETTES.map((name) => (
                        <button
                          key={name}
                          type="button"
                          role="radio"
                          aria-checked={palette === name}
                          aria-label={`${name} palette`}
                          onClick={() => void setPalette(name)}
                          className={`h-11 w-11 rounded-full border-2 cursor-pointer ${
                            palette === name ? "border-[var(--color-brass-deep)]" : "border-transparent"
                          }`}
                          style={{ backgroundColor: SWATCH[name] }}
                        />
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-[8px] text-[12px] font-medium text-[#A64545] hover:bg-[#FBEAEA] cursor-pointer text-left"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign out</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {isReadOnlyView && (
        <div className="fixed top-16 left-0 lg:left-60 right-0 z-20 bg-[var(--color-brass-soft)]/35 hairline-b px-4 lg:px-7 py-2 flex items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-2 text-[12px] font-semibold text-[var(--color-ink-deep)]">
            <Eye className="w-4 h-4 text-[var(--color-brass-deep)]" />
            <span>Viewing {viewedCouncil?.shortName ?? "Local Council"} (read-only)</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setViewingCouncilId(null);
              navigate("/app/overview");
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[var(--color-ink)] hover:bg-[var(--color-canvas-sunk)] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to USG</span>
          </button>
        </div>
      )}

      <ConfirmDialog
        open={confirmClear}
        title="Clear all notifications?"
        message="Every notification in your inbox will be removed. This cannot be undone."
        confirmLabel="Clear all"
        destructive
        loading={clearing}
        onCancel={() => setConfirmClear(false)}
        onConfirm={async () => {
          setClearing(true);
          try {
            await clearAllNotifications();
          } catch {
            pushToast("Could not clear notifications", "Please try again.", "error");
          } finally {
            setClearing(false);
            setConfirmClear(false);
          }
        }}
      />
    </>
  );
};
