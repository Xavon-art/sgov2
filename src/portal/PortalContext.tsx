import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { buildPortalSnapshot, type PortalSnapshot } from "./adapter";
import type { Council, NotificationItem, PortalPermissions } from "./types";
import { useRealtimeSignals } from "@/lib/realtime";
import { normalizePalette, type Palette } from "./theme";

type ToastTone = "success" | "error" | "warning" | "info";
type Toast = { id: string; title: string; detail?: string; tone: ToastTone };

type PortalContextValue = PortalSnapshot & {
  loading: boolean;
  error: string | null;
  signedOut: boolean;
  pollTick: number;
  triggerRefresh: () => void;
  toasts: Toast[];
  pushToast: (title: string, detail?: string, tone?: ToastTone) => void;
  dismissToast: (id: string) => void;
  viewingCouncilId: string | null;
  setViewingCouncilId: (id: string | null) => void;
  isReadOnlyView: boolean;
  effectiveCouncilId: string;
  ownCouncil: Council | null;
  viewedCouncil: Council | null;
  signOut: () => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  clearAllNotifications: () => Promise<void>;
  palette: Palette;
  setPalette: (palette: Palette) => Promise<void>;
};

const EMPTY_NOW = "1970-01-01T00:00:00.000Z";

const EMPTY_PERMISSIONS: PortalPermissions = {
  reviewSubmissions: false,
  bulkReview: false,
  allocateBudget: false,
  approveReleases: false,
  reviewBudgetReleases: false,
  flagOverdueLiquidation: false,
  manageUsers: false,
  broadcastAnnouncement: false,
  exportUniversityReport: false,
  viewAdminPages: false,
  createDraft: false,
  submitFinal: false,
  requestBudgetRelease: false,
  moduleGrants: [],
};

const EMPTY_SNAPSHOT: PortalSnapshot = {
  user: {
    id: "",
    councilId: "",
    name: "",
    email: "",
    role: "lsg_president",
    title: "",
    governanceModel: "",
    accountKind: "",
    active: false,
    createdBy: "",
    createdAt: "",
    updatedAt: "",
  },
  councils: [],
  submissions: [],
  budgets: [],
  pool: {
    id: "",
    academicYear: "",
    periodType: "annual",
    periodLabel: "",
    totalPool: 0,
    updatedBy: "",
    updatedAt: "",
  },
  budgetSummary: {
    totalPool: 0,
    totalCouncilAllocated: 0,
    totalEventAllocated: 0,
    unallocatedPool: 0,
    totalReleased: 0,
    totalSpent: 0,
    totalRemaining: 0,
    overAllocated: false,
  },
  requests: [],
  events: [],
  requirements: [],
  announcements: [],
  notifications: [],
  unreadCount: 0,
  featuredSummary: null,
  permissions: { ...EMPTY_PERMISSIONS, moduleGrants: [] },
  isUsg: false,
  isUnitary: false,
  governanceModel: "",
  accountKind: "",
  isAdmin: false,
  ownCouncilId: "",
  scopeLabel: "",
  roleBadge: "",
  serverNow: EMPTY_NOW,
  lock: null,
};

const PortalContext = createContext<PortalContextValue | null>(null);

export function PortalProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<PortalSnapshot>(EMPTY_SNAPSHOT);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [pollTick, setPollTick] = useState(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [viewingCouncilId, setViewingCouncilId] = useState<string | null>(null);
  const [palette, setPaletteState] = useState<Palette>("navy");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/portal/session", { cache: "no-store" });
      const payload = await response.json().catch(() => ({}));

      // Only a real 401 signs the officer out. A 5xx, a timeout, or a transient
      // database failure used to wipe the snapshot, which sent the user to the
      // login page on every realtime refresh. Keep the last good snapshot and
      // retry on the next tick instead.
      if (response.status === 401) {
        setSnapshot(EMPTY_SNAPSHOT);
        setSignedOut(true);
        setError(payload.message ?? "Sign in to continue.");
        return;
      }
      if (!response.ok || !payload.ok) {
        setError(payload.message ?? "We could not refresh your workspace. Retrying shortly.");
        return;
      }

      setSnapshot(buildPortalSnapshot(payload));
      setSignedOut(false);
      setError(null);
    } catch {
      setError("We could not reach the server. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load, pollTick]);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/portal/palette", { cache: "no-store" });
        const data = await res.json();
        if (!res.ok || !data.ok) return;
        const next = normalizePalette(data.palette);
        setPaletteState(next);
        document.documentElement.dataset.palette = next;
        localStorage.setItem("sgov-palette", next);
      } catch {
        // Keep the bootstrap palette; the next poll retries.
      }
    })();
  }, [pollTick]);

  useEffect(() => {
    const timer = setInterval(() => setPollTick((tick) => tick + 1), 60_000);
    return () => clearInterval(timer);
  }, []);

  const triggerRefresh = useCallback(() => {
    setPollTick((tick) => tick + 1);
  }, []);

  // Realtime: whenever Supabase signals a change for this account, refresh the portal snapshot.
  // Messages are deliberately excluded -- the Inbox subscribes to those itself, and
  // reloading the whole session on every chat message made the app look like it refreshed.
  // Admin kinds (audit/compliance/alert_settings) are produced for USG-side accounts only.
  useRealtimeSignals(
    snapshot.user.id || null,
    [
      "notification",
      "structure",
      "task",
      "budget",
      "event",
      "invite",
      "unit",
      "audit",
      "compliance",
      "alert_settings",
      "survey",
    ],
    triggerRefresh,
  );

  const pushToast = useCallback((title: string, detail?: string, tone: ToastTone = "info") => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setToasts((current) => [...current, { id, title, detail, tone }]);
    setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 5_000);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const isReadOnlyView = Boolean(
    snapshot.isUsg && viewingCouncilId && viewingCouncilId !== snapshot.ownCouncilId,
  );
  const effectiveCouncilId = isReadOnlyView
    ? (viewingCouncilId as string)
    : snapshot.ownCouncilId;
  const ownCouncil =
    snapshot.councils.find((council) => council.id === snapshot.ownCouncilId) ?? null;
  const viewedCouncil = viewingCouncilId
    ? (snapshot.councils.find((council) => council.id === viewingCouncilId) ?? null)
    : null;

  const signOut = useCallback(async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      setSnapshot(EMPTY_SNAPSHOT);
      setSignedOut(true);
      setViewingCouncilId(null);
    }
  }, []);

  const markNotificationRead = useCallback(
    async (id: string) => {
      const wasUnread = snapshot.notifications.some((item) => item.id === id && !item.readAt);
      const now = new Date().toISOString();
      setSnapshot((current) => ({
        ...current,
        notifications: current.notifications.map((item) =>
          item.id === id ? { ...item, readAt: item.readAt ?? now } : item,
        ),
        unreadCount: Math.max(0, current.unreadCount - (wasUnread ? 1 : 0)),
      }));

      try {
        const response = await fetch(`/api/notifications/${encodeURIComponent(id)}/read`, {
          method: "POST",
        });
        if (!response.ok) throw new Error("read failed");
      } catch {
        triggerRefresh();
        return;
      }
      triggerRefresh();
    },
    [snapshot.notifications, triggerRefresh],
  );

  const markAllNotificationsRead = useCallback(async () => {
    try {
      const response = await fetch("/api/notifications/read-all", { method: "POST" });
      if (!response.ok) throw new Error("read-all failed");
      setSnapshot((current) => ({
        ...current,
        notifications: current.notifications.map((item) => ({
          ...item,
          readAt: item.readAt ?? new Date().toISOString(),
        })),
        unreadCount: 0,
      }));
    } catch {
      triggerRefresh();
      return;
    }
    triggerRefresh();
  }, [triggerRefresh]);

  const clearAllNotifications = useCallback(async () => {
    try {
      const response = await fetch("/api/notifications/clear", { method: "DELETE" });
      if (!response.ok) throw new Error("clear failed");
      setSnapshot((current) => ({ ...current, notifications: [], unreadCount: 0 }));
    } catch {
      pushToast("Could not clear notifications", "Please try again.", "error");
      triggerRefresh();
      return;
    }
    triggerRefresh();
  }, [pushToast, triggerRefresh]);

  // Apply per-user appearance settings from DB (shared by USG + LSG dashboards).
  useEffect(() => {
    if (!snapshot.user.id) return;
    const colorRaw = snapshot.user.themeColor ?? "#16324f";
    const color = /^#[0-9A-Fa-f]{6}$/.test(colorRaw) ? colorRaw.toLowerCase() : "#16324f";
    const mode = snapshot.user.themeMode === "dark" || snapshot.user.themeMode === "system"
      ? snapshot.user.themeMode
      : "light";
    const root = document.documentElement;
    root.style.setProperty("--primary-color", color);
    root.style.setProperty("--color-brass", color);
    root.style.setProperty("--color-brass-deep", color);
    // Auto-contrast foreground for primary surfaces.
    const r = parseInt(color.slice(1, 3), 16);
    const g = parseInt(color.slice(3, 5), 16);
    const b = parseInt(color.slice(5, 7), 16);
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    root.style.setProperty("--primary-foreground", luminance > 0.6 ? "#111827" : "#ffffff");

    const resolved = mode === "system"
      ? (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
      : mode;
    root.setAttribute("data-theme", resolved);
    root.classList.toggle("dark", resolved === "dark");
    try {
      localStorage.setItem("sgov-theme-mode", mode);
      localStorage.setItem("sgov-theme", resolved);
      localStorage.setItem("sgov-primary-color", color);
      localStorage.setItem("sgov-theme-color", color);
    } catch {
      // ignore
    }
  }, [snapshot.user.id, snapshot.user.themeColor, snapshot.user.themeMode]);

  const setPalette = useCallback(
    async (next: Palette) => {
      setPaletteState(next);
      document.documentElement.dataset.palette = next;
      localStorage.setItem("sgov-palette", next);
      try {
        const res = await fetch("/api/portal/palette", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ palette: next }),
        });
        if (!res.ok) throw new Error("save failed");
      } catch {
        pushToast("Could not save appearance", "It will apply until you refresh.", "error");
      }
    },
    [pushToast],
  );

  const value = useMemo<PortalContextValue>(
    () => ({
      ...snapshot,
      loading,
      error,
      signedOut,
      pollTick,
      triggerRefresh,
      toasts,
      pushToast,
      dismissToast,
      viewingCouncilId,
      setViewingCouncilId,
      isReadOnlyView,
      effectiveCouncilId,
      ownCouncil,
      viewedCouncil,
      signOut,
      markNotificationRead,
      markAllNotificationsRead,
      clearAllNotifications,
      palette,
      setPalette,
    }),
    [
      snapshot,
      loading,
      error,
      signedOut,
      pollTick,
      triggerRefresh,
      toasts,
      pushToast,
      dismissToast,
      viewingCouncilId,
      isReadOnlyView,
      effectiveCouncilId,
      ownCouncil,
      viewedCouncil,
      signOut,
      markNotificationRead,
      markAllNotificationsRead,
      clearAllNotifications,
      palette,
      setPalette,
    ],
  );

  return <PortalContext.Provider value={value}>{children}</PortalContext.Provider>;
}

export function usePortal(): PortalContextValue {
  const context = useContext(PortalContext);
  if (!context) throw new Error("usePortal must be used inside PortalProvider.");
  return context;
}

/** Source-compatible auth hook surface used by the ported dashboard shell. */
export function useAuth() {
  const portal = usePortal();
  return {
    user: portal.user.id ? portal.user : null,
    notifications: portal.notifications as NotificationItem[],
    unreadCount: portal.unreadCount,
    announcements: portal.announcements,
    pollTick: portal.pollTick,
    toasts: portal.toasts,
    pushToast: portal.pushToast,
    dismissToast: portal.dismissToast,
    triggerRefresh: portal.triggerRefresh,
    signOut: portal.signOut,
    markNotificationRead: portal.markNotificationRead,
    markAllNotificationsRead: portal.markAllNotificationsRead,
    clearAllNotifications: portal.clearAllNotifications,
    palette: portal.palette,
    setPalette: portal.setPalette,
  };
}

/** Source-compatible scope hook surface used by the ported dashboard. */
export function useScope() {
  const portal = usePortal();
  return {
    councils: portal.councils,
    isUsg: portal.isUsg,
    isAdmin: portal.isAdmin,
    isUnitary: portal.isUnitary,
    governanceModel: portal.governanceModel,
    accountKind: portal.accountKind,
    isLsg: portal.user.role === 'lsg_president',
    isReadOnlyView: portal.isReadOnlyView,
    effectiveCouncilId: portal.effectiveCouncilId,
    setViewingCouncilId: portal.setViewingCouncilId,
    ownCouncil: portal.ownCouncil,
    viewedCouncil: portal.viewedCouncil,
    scopeLabel: portal.scopeLabel,
    roleBadge: portal.roleBadge,
    can: portal.permissions,
  };
}
