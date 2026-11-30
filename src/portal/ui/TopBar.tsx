import React, { useState } from "react";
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
    pushToast,
    signOut,
  } = useAuth();
  const { isReadOnlyView, viewedCouncil, setViewingCouncilId } = useScope();

  const [notifOpen, setNotifOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [clearing, setClearing] = useState(false);

  const handleSignOut = async () => {
    await signOut();
    navigate("/login", { replace: true });
  };

  return (
    <>
      <header className="fixed top-0 left-0 lg:left-60 right-0 h-16 bg-[#FAFAF7]/95 backdrop-blur hairline-b z-30 px-4 lg:px-7 flex items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className="lg:hidden p-1.5 rounded-[8px] text-[#16324F] hover:bg-[#F4F2EA] cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>

          <h2 className="font-serif-title text-[19px] font-semibold text-[#0D2135] truncate hidden sm:block">
            {title}
          </h2>

          <div className="relative flex-1 max-w-md ml-0 sm:ml-3">
            <Search className="w-4 h-4 text-[#7D8EA1] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder="Search submissions, ref codes, files..."
              className="w-full pl-9 pr-3 py-1.5 rounded-[8px] bg-white hairline-border text-[13px] text-[#16324F] placeholder:text-[#7D8EA1]"
            />
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setNotifOpen((open) => !open);
                setMenuOpen(false);
              }}
              aria-label="Notifications"
              className="relative p-2 rounded-[8px] text-[#4A6580] hover:text-[#0D2135] hover:bg-[#F4F2EA] cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#A8822F] text-white text-[10px] font-semibold flex items-center justify-center tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 mt-2 w-80 bg-white rounded-[16px] hairline-border overflow-hidden z-50">
                <div className="px-4 py-2.5 bg-[#F4F2EA] hairline-b flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-[#0D2135]">
                    Notifications ({unreadCount} unread)
                  </span>
                  <div className="flex items-center gap-3">
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        disabled={clearing}
                        onClick={() => void markAllNotificationsRead()}
                        className="text-[11px] font-semibold text-[#A8822F] hover:underline cursor-pointer disabled:opacity-50"
                      >
                        Mark all read
                      </button>
                    )}
                    {notifications.length > 0 && (
                      <button
                        type="button"
                        disabled={clearing}
                        onClick={async () => {
                          setClearing(true);
                          try {
                            await clearAllNotifications();
                          } catch {
                            pushToast("Could not clear notifications", "Please try again.", "error");
                          } finally {
                            setClearing(false);
                          }
                        }}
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
                    <p className="p-4 text-[12px] text-[#7D8EA1] text-center">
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
                          className={`w-full text-left px-4 py-3 hover:bg-[#FAFAF7] transition-colors cursor-pointer ${
                            isRead ? "opacity-75" : "bg-[#E7D3A1]/15"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-[12px] font-semibold text-[#0D2135]">
                              {item.title}
                            </span>
                            {!isRead && (
                              <span className="w-2 h-2 rounded-full bg-[#A8822F] mt-1 shrink-0" />
                            )}
                          </div>
                          <p className="text-[12px] text-[#4A6580] mt-0.5 line-clamp-2">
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

          <div className="h-5 w-px bg-[rgba(22,50,79,0.12)]" />

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setMenuOpen((open) => !open);
                setNotifOpen(false);
              }}
              className="flex items-center gap-2 px-2 py-1 rounded-[8px] hover:bg-[#F4F2EA] cursor-pointer"
            >
              <div className="w-7 h-7 rounded-full bg-[#16324F] text-[#E7D3A1] flex items-center justify-center text-[11px] font-semibold">
                {initials(user?.name ?? "")}
              </div>
              <div className="hidden md:flex flex-col text-left">
                <span className="text-[12px] font-semibold text-[#0D2135] leading-none">
                  {user?.name}
                </span>
                <span className="text-[11px] text-[#4A6580] leading-none mt-1">
                  {user?.title}
                </span>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-[#7D8EA1]" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 mt-2 w-64 bg-white rounded-[16px] hairline-border overflow-hidden z-50">
                <div className="px-4 py-3 bg-[#F4F2EA] hairline-b">
                  <div className="flex items-center gap-2 text-[#0D2135]">
                    <UserIcon className="w-4 h-4 text-[#4A6580]" />
                    <span className="text-[13px] font-semibold">{user?.name}</span>
                  </div>
                  <p className="text-[11px] text-[#4A6580] mt-0.5">{user?.email}</p>
                  <p className="text-[11px] text-[#7D8EA1] mt-0.5">{user?.title}</p>
                </div>
                <div className="p-1.5 flex flex-col gap-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      navigate("/app/profile");
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-[8px] text-[12px] font-medium text-[#16324F] hover:bg-[#F4F2EA] cursor-pointer text-left"
                  >
                    <UserIcon className="w-3.5 h-3.5" />
                    <span>Your profile</span>
                  </button>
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
        <div className="fixed top-16 left-0 lg:left-60 right-0 z-20 bg-[#E7D3A1]/35 hairline-b px-4 lg:px-7 py-2 flex items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-2 text-[12px] font-semibold text-[#0D2135]">
            <Eye className="w-4 h-4 text-[#A8822F]" />
            <span>Viewing {viewedCouncil?.shortName ?? "Local Council"} (read-only)</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setViewingCouncilId(null);
              navigate("/app/overview");
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#16324F] hover:bg-[#F4F2EA] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to USG</span>
          </button>
        </div>
      )}
    </>
  );
};
