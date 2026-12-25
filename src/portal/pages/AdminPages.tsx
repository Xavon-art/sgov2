import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Copy,
  FileText,
  Megaphone,
  Power,
  RotateCcw,
  Trash2,
  UserPlus,
  UserX,
} from "lucide-react";
import { useAuth, usePortal, useScope } from "../PortalContext";
import type { AlertSettings, AuditLogEntry, ComplianceRow } from "../sourceDomain";
import { api } from "../api";
import { StatusPill } from "../components/ui/StatusPill";
import { SummaryStrip } from "../components/ui/SummaryStrip";
import { UnitaryInviteForm } from "../components/UnitaryInviteForm";
import {
  AccountActionDialog,
  SelfDeleteDialog,
  type ManagedAccount,
} from "../components/AccountLifecycleDialogs";

function formatPhp(n: number): string {
  return `₱${n.toLocaleString("en-PH")}`;
}

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-PH", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

// ==================== 1. COMPLIANCE SCORECARD ====================
export const CompliancePage: React.FC = () => {
  const { pushToast, triggerRefresh } = useAuth();
  const portal = usePortal();
  const { can } = useScope();
  const navigate = useNavigate();

  const [rows, setRows] = useState<ComplianceRow[]>([]);
  const [remindRow, setRemindRow] = useState<ComplianceRow | null>(null);
  const [remindMessage, setRemindMessage] = useState("");
  const [sendingReminder, setSendingReminder] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadCompliance = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch("/api/compliance", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.message || "Failed to load compliance.");
      setRows(Array.isArray(data.compliance) ? data.compliance : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load compliance.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCompliance();
  }, [loadCompliance, portal.pollTick]);

  const openRemindModal = (row: ComplianceRow) => {
    setRemindRow(row);
    setRemindMessage("");
  };

  const sendReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remindRow) return;
    setSendingReminder(true);
    try {
      const res = await fetch(`/api/compliance/${encodeURIComponent(remindRow.councilId)}/remind`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: remindMessage.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.message || "Failed to send reminder.");
      pushToast("Reminder sent", `${remindRow.councilName} was notified.`, "success");
      setRemindRow(null);
      setRemindMessage("");
      void loadCompliance();
      triggerRefresh();
    } catch (err) {
      pushToast("Reminder failed", err instanceof Error ? err.message : "Unable to send reminder.", "error");
    } finally {
      setSendingReminder(false);
    }
  };

  const remindAll = async () => {
    setSendingReminder(true);
    try {
      const res = await fetch("/api/compliance/all/remind", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: remindMessage.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.message || "Failed to send reminders.");
      pushToast("Reminders sent", `${data.notified ?? 0} council account(s) notified.`, "success");
      triggerRefresh();
    } catch (err) {
      pushToast("Reminder failed", err instanceof Error ? err.message : "Unable to send reminders.", "error");
    } finally {
      setSendingReminder(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">Compliance Scorecard</h1>
          <p className="text-[13px] text-[#4A6580] mt-1">Cross-council live compliance tracking and reminder dispatch.</p>
        </div>
      </div>

      <SummaryStrip
        items={[
          { label: "Councils Tracked", value: rows.length, sublabel: "Local councils monitored", accent: "default" },
          { label: "On track", value: rows.filter((r) => r.standing === "On track").length, sublabel: "Meeting all SLAs", accent: "success" },
          { label: "Needs follow-up", value: rows.filter((r) => r.standing === "Needs follow-up").length, sublabel: "Attention required", accent: "brass" },
          { label: "At risk", value: rows.filter((r) => r.standing === "At risk").length, sublabel: "Escalation needed", accent: "danger" },
        ]}
        caption="Compliance score based on submissions, budgets, and overdue assignments."
      />

      <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
        <div className="px-5 py-3.5 hairline-b flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-[15px] font-semibold text-[#0D2135]">Council Compliance</h2>
          </div>
          <div className="flex items-center gap-2">
            {can.manageUsers && rows.length > 0 && (
              <button
                type="button"
                onClick={() => void remindAll()}
                disabled={sendingReminder}
                className="px-3 py-1.5 rounded-[8px] bg-[#16324F] hover:bg-[#0D2135] disabled:opacity-60 text-white text-[12px] font-semibold cursor-pointer"
              >
                {sendingReminder ? "Sending…" : "Remind All"}
              </button>
            )}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#FAFAF7] text-[#4A6580] text-[11px] font-semibold uppercase tracking-wider hairline-b">
                <th className="py-3 px-4">Council</th>
                <th className="py-3 px-4 text-center">Req Assigned</th>
                <th className="py-3 px-4 text-center">Req Approved</th>
                <th className="py-3 px-4 text-center">Submissions</th>
                <th className="py-3 px-4 text-right">Budget Spent</th>
                <th className="py-3 px-4">Overdue</th>
                <th className="py-3 px-4">Standing</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgba(22,50,79,0.08)] text-[13px]">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 px-4 text-center text-[#7D8EA1] text-[13px]">
                    {loading ? "Loading compliance data…" : error ?? "No compliance data available."}
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.councilId} className="hover:bg-[#FAFAF7] transition-colors">
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-[#0D2135]">{row.councilName}</p>
                      <p className="text-[11px] text-[#7D8EA1]">{row.campus}</p>
                    </td>
                    <td className="py-3.5 px-4 text-center tabular-nums">{row.reqAssigned}</td>
                    <td className="py-3.5 px-4 text-center tabular-nums">{row.reqApproved}</td>
                    <td className="py-3.5 px-4 text-center tabular-nums">{row.subTotal}</td>
                    <td className="py-3.5 px-4 text-right tabular-nums">{formatPhp(row.budgetSpent)}</td>
                    <td className="py-3.5 px-4 text-center">
                      {row.overdueDays > 0 ? (
                        <span className="px-2 py-0.5 rounded-full bg-[#FBEAEA] text-[#A64545] text-[11px] font-semibold">
                          {row.overdueDays}d late
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-[#EAF2EC] text-[#4F7A5A] text-[11px] font-semibold">
                          Clear
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusPill status={row.standing} />
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      {can.manageUsers ? (
                        <button
                          type="button"
                          onClick={() => openRemindModal(row)}
                          className="px-3 py-1.5 rounded-[8px] bg-[#F4F2EA] hover:bg-[#EAE7DC] text-[12px] font-semibold text-[#16324F] cursor-pointer"
                        >
                          Remind
                        </button>
                      ) : (
                        <span className="text-[11px] text-[#7D8EA1]">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {remindRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#0D2135]/40"
            onClick={() => setRemindRow(null)}
          />
          <div className="relative z-10 w-full max-w-md bg-white rounded-[16px] hairline-border p-6">
            <h3 className="font-serif-title text-[20px] font-semibold text-[#0D2135]">Send Reminder</h3>
            <p className="text-[13px] text-[#4A6580] mt-1">Notify {remindRow.councilName} about outstanding items.</p>
            <form onSubmit={sendReminder} className="mt-4 space-y-3">
              <div>
                <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">Message</label>
                <textarea
                  rows={3}
                  value={remindMessage}
                  onChange={(e) => setRemindMessage(e.target.value)}
                  placeholder="Enter reminder message…"
                  className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setRemindRow(null)}
                  className="px-4 py-2 rounded-[8px] bg-[#F4F2EA] text-[12px] font-medium text-[#16324F] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={sendingReminder}
                  className="px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold hover:bg-[#0D2135] cursor-pointer disabled:opacity-60"
                >
                  {sendingReminder ? "Sending…" : "Send Reminder"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

// ==================== 2. ALERTS ====================
export const AlertsPage: React.FC = () => {
  const { pushToast, triggerRefresh } = useAuth();
  const portal = usePortal();
  const { isUsg, can } = useScope();
  const navigate = useNavigate();

  const [alerts, setAlerts] = useState<Array<{
    id: string;
    category: string;
    severity: "high" | "medium";
    councilId: string;
    councilName: string;
    title: string;
    detail: string;
    linkPath: string;
    createdAt: string;
  }>>([]);
  const [settings, setSettings] = useState<AlertSettings>({
    verificationStuckDays: 5,
    liquidationOverdueDays: 7,
    upcomingDeadlineDays: 3,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [broadcastMessage, setBroadcastMessage] = useState("");
  const [broadcasting, setBroadcasting] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch("/api/alerts", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.message || "Failed to load alerts.");
      setAlerts(data.alerts ?? []);
      if (isUsg && data.settings) setSettings(data.settings);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load alerts.");
    } finally {
      setLoading(false);
    }
  }, [isUsg]);

  useEffect(() => {
    void load();
  }, [load, portal.pollTick]);

  const updateSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch("/api/alerts/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.message || "Failed to update settings.");
      setSettings(data.settings ?? settings);
      pushToast("Alert settings updated", "Thresholds saved successfully.", "success");
      void load();
    } catch (err) {
      pushToast("Update failed", err instanceof Error ? err.message : "Unable to save settings.", "error");
    }
  };

  const createBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastMessage.trim()) return;
    setBroadcasting(true);
    try {
      const res = await fetch("/api/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "University Announcement",
          body: broadcastMessage.trim(),
          link: "/app",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.message || "Failed to broadcast.");
      const notified = typeof data.notified === "number" ? data.notified : null;
      pushToast(
        "Broadcast sent",
        notified !== null
          ? `Announcement delivered to ${notified} account${notified === 1 ? "" : "s"}.`
          : "Announcement delivered.",
        "success",
      );
      setBroadcastMessage("");
      setBroadcastOpen(false);
      void load();
      triggerRefresh();
    } catch (err) {
      pushToast("Broadcast failed", err instanceof Error ? err.message : "Unable to send announcement.", "error");
    } finally {
      setBroadcasting(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">SLA Alerts</h1>
          <p className="text-[13px] text-[#4A6580] mt-1">Alert thresholds, announcements, and council status.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => { void load(); pushToast("Alerts refreshed", "Showing latest SLA status.", "info"); }}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580] hover:bg-[#F4F2EA] cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Refresh</span>
          </button>
          {can.broadcastAnnouncement && (
            <button
              type="button"
              onClick={() => setBroadcastOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[8px] bg-[#E7D3A1] hover:bg-[#DFC484] text-[#0D2135] text-[12px] font-semibold cursor-pointer"
            >
              <Megaphone className="w-4 h-4" />
              <span>Announce</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="bg-white rounded-[16px] hairline-border p-4 text-[12px] text-[#A64545]">{error}</div>
      )}

      <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
        <div className="px-5 py-4 flex items-center justify-between gap-3 border-b border-[rgba(22,50,79,0.08)]">
          <div>
            <h2 className="text-[15px] font-semibold text-[#0D2135]">Active Alerts</h2>
            <p className="text-[12px] text-[#4A6580] mt-1">Live compliance and SLA alerts across all councils.</p>
          </div>
          <span className="text-[11px] text-[#7D8EA1]">{alerts.length} active</span>
        </div>
        <div className="divide-y divide-[rgba(22,50,79,0.08)]">
          {loading ? (
            <div className="px-5 py-8 text-center text-[12px] text-[#7D8EA1]">Loading alerts…</div>
          ) : alerts.length === 0 ? (
            <div className="px-5 py-8 text-center text-[#7D8EA1] text-[12px]">
              No active alerts. All councils are within SLA thresholds.
            </div>
          ) : (
            alerts.map((alert) => (
              <div key={alert.id} className="px-5 py-3 flex items-start justify-between gap-3 hover:bg-[#FAFAF7]">
                <div className="flex items-start gap-2">
                  <div className={`w-2 h-2 rounded-full shrink-0 mt-0.5 ${alert.severity === "high" ? "bg-[#A64545]" : "bg-[#B8693A]"}`} />
                  <div>
                    <p className="text-[13px] font-medium text-[#0D2135]">{alert.title}</p>
                    <p className="text-[12px] text-[#4A6580]">
                      {alert.councilName ? `${alert.councilName} · ` : ""}{alert.detail}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => alert.linkPath && navigate(alert.linkPath)}
                  className="text-[12px] font-semibold text-[#16324F] hover:underline cursor-pointer"
                >
                  View →
                </button>
              </div>
            ))
          )}
        </div>
      </section>

      {isUsg && (
        <section className="bg-[#F4F2EA] rounded-[16px] hairline-border p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[15px] font-semibold text-[#0D2135]">Alert Thresholds</h2>
          </div>
          <form onSubmit={updateSettings} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">
                Verification Stuck (days)
              </label>
              <input
                type="number"
                value={settings.verificationStuckDays}
                onChange={(e) => setSettings({ ...settings, verificationStuckDays: Number(e.target.value) || 0 })}
                className="w-full px-3 py-2 rounded-[8px] bg-white hairline-border text-[13px]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">
                Liquidation Overdue (days)
              </label>
              <input
                type="number"
                value={settings.liquidationOverdueDays}
                onChange={(e) => setSettings({ ...settings, liquidationOverdueDays: Number(e.target.value) || 0 })}
                className="w-full px-3 py-2 rounded-[8px] bg-white hairline-border text-[13px]"
              />
              <p className="text-[11px] text-[#7D8EA1] mt-1">Setting kept for future liquidation tracking.</p>
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">
                Upcoming Deadline (days)
              </label>
              <input
                type="number"
                value={settings.upcomingDeadlineDays}
                onChange={(e) => setSettings({ ...settings, upcomingDeadlineDays: Number(e.target.value) || 0 })}
                className="w-full px-3 py-2 rounded-[8px] bg-white hairline-border text-[13px]"
              />
            </div>
            <button
              type="submit"
              className="col-span-1 sm:col-span-3 px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold hover:bg-[#0D2135] cursor-pointer disabled:opacity-60"
            >
              Save Thresholds
            </button>
          </form>
        </section>
      )}

      {broadcastOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-[#0D2135]/40" onClick={() => setBroadcastOpen(false)} />
          <div className="relative z-10 w-full max-w-md bg-white rounded-[16px] hairline-border p-6">
            <h3 className="font-serif-title text-[20px] font-semibold text-[#0D2135]">Send Announcement</h3>
            <p className="text-[13px] text-[#4A6580] mt-1">Deliver this announcement to all councils.</p>
            <form onSubmit={createBroadcast} className="mt-4 space-y-3">
              <textarea
                rows={3}
                value={broadcastMessage}
                onChange={(e) => setBroadcastMessage(e.target.value)}
                placeholder="Type your announcement…"
                className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px]"
              />
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setBroadcastOpen(false)}
                  className="px-4 py-2 rounded-[8px] bg-[#F4F2EA] text-[12px] font-medium text-[#16324F] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={broadcasting}
                  className="px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold hover:bg-[#0D2135] cursor-pointer disabled:opacity-60"
                >
                  {broadcasting ? "Sending…" : "Send Announcement"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

// ==================== 3. COUNCIL MANAGEMENT ====================
export const CouncilManagementPage: React.FC = () => {
  const { pushToast, triggerRefresh } = useAuth();
  const portal = usePortal();

  const councils = portal.councils;

  // ===== Accounts under the USG =====
  const [managed, setManaged] = useState<ManagedAccount[]>([]);
  const [managedLoading, setManagedLoading] = useState(false);
  const [actionTarget, setActionTarget] = useState<{
    account: ManagedAccount;
    action: "deactivate" | "delete";
  } | null>(null);
  const [selfDeleteOpen, setSelfDeleteOpen] = useState(false);
  const [reactivatingId, setReactivatingId] = useState<string | null>(null);

  const loadManaged = useCallback(async () => {
    setManagedLoading(true);
    try {
      const res = await fetch("/api/account/managed", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) setManaged((data.accounts ?? []) as ManagedAccount[]);
    } catch {
      // The list simply stays as it was; the poll retries.
    } finally {
      setManagedLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadManaged();
  }, [loadManaged, portal.pollTick]);

  const handleReactivateAccount = async (account: ManagedAccount) => {
    if (
      !window.confirm(
        `Reactivate ${account.displayName || account.email}? They will be able to sign in again.`,
      )
    ) {
      return;
    }
    setReactivatingId(account.id);
    try {
      const res = await fetch("/api/account/actions/reactivate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetId: account.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.message ?? "Could not reactivate that account.");
      }
      pushToast("Account reactivated", data.message ?? "The account is active again.", "success");
      void loadManaged();
      void loadInvites();
      triggerRefresh();
    } catch (err) {
      pushToast(
        "Reactivate failed",
        err instanceof Error ? err.message : "Unable to reactivate that account.",
        "error",
      );
    } finally {
      setReactivatingId(null);
    }
  };

  // ===== Invite LSG state =====
  type InviteRow = {
    id: string;
    email: string;
    campusName: string;
    unitType: string;
    unitId?: string | null;
    status: string;
    invitedBy: string;
    createdAt: string;
    activatedAt: string | null;
    expiresAt: string;
    positionTitle?: string;
    permissions?: string[];
  };

  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [email, setEmail] = useState("");
  const [campusName, setCampusName] = useState("");
  const [resending, setResending] = useState<string | null>(null);

  const loadInvites = useCallback(async () => {
    setInviteLoading(true);
    try {
      const res = await api.invites.list();
      if (res.ok && res.invites) {
        setInvites(res.invites);
      }
    } catch {
      // handled gracefully
    } finally {
      setInviteLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInvites();
  }, [loadInvites, portal.pollTick]);

  const pendingInvites = useMemo(
    () => invites.filter((i) => i.status.toLowerCase() === "pending"),
    [invites]
  );

  const activatedInviteUnitIds = useMemo(
    () =>
      new Set(
        invites
          .filter((i) => i.status.toLowerCase() === "activated" && i.unitId)
          .map((i) => i.unitId!)
      ),
    [invites]
  );

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || (!portal.isUnitary && !campusName.trim())) {
      pushToast("Missing fields", portal.isUnitary ? "Please enter an email." : "Please enter both email and campus/location.", "error");
      return;
    }
    setInviting(true);
    try {
      const res = await api.invites.create({
        email: email.trim(),
        campusName: campusName.trim(),
        unitType: portal.isUnitary ? "council" : "lsg",
      });

      if (res.ok) {
        pushToast("Invitation sent", `Invite delivered to ${res.email}.`, "success");
        setEmail("");
        setCampusName("");
        void loadInvites();
      } else {
        pushToast("Invite failed", res.message ?? "We could not create that invitation.", "error");
      }
    } catch (err) {
      pushToast("Invite failed", err instanceof Error ? err.message : "Unable to send invitation.", "error");
    } finally {
      setInviting(false);
    }
  };

  const handleResend = async (inviteId: string) => {
    setResending(inviteId);
    try {
      const res = await fetch(`/api/invites/resend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inviteId }),
      });
      if (!res.ok) throw new Error("Resend failed");
      pushToast("Invite resent", "A new invitation email has been sent.", "success");
      void loadInvites();
    } catch (err) {
      pushToast("Resend failed", err instanceof Error ? err.message : "Unable to resend invitation.", "error");
    } finally {
      setResending(null);
    }
  };

  const handleCancel = async (inviteId: string) => {
    if (!window.confirm("Cancel this invitation? The invitee will not be able to activate it.")) return;
    try {
      const res = await fetch(`/api/invites/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inviteId }),
      });
      if (!res.ok) throw new Error("Cancel failed");
      pushToast("Invitation cancelled", "The invitee can no longer activate this invite.", "success");
      void loadInvites();
    } catch (err) {
      pushToast("Cancel failed", err instanceof Error ? err.message : "Unable to cancel invitation.", "error");
    }
  };



  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">Council Management</h1>
          <p className="text-[13px] text-[#4A6580] mt-1">{portal.isUnitary ? "Invite central council officers, set position and module permissions, and manage accounts." : "Pending account verification, council directory, LSG invitations, and role control."}</p>
        </div>
      </div>

      {/* ===== INVITE LSG SECTION ===== */}
      <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
        <div className="px-5 py-3.5 hairline-b flex items-center justify-between">
          <div className="flex items-center gap-2">
            <UserPlus className="w-5 h-5 text-[#16324F]" />
            <h2 className="text-[15px] font-semibold text-[#0D2135]">{portal.isUnitary ? "Invite Central Council Officers" : "Invite LSG Council"}</h2>
          </div>
          <div className="text-[12px] font-semibold text-[#4A6580]">
            {pendingInvites.length} pending
          </div>
        </div>
        <div className="px-5 py-4">
          {portal.isUnitary ? (
            <UnitaryInviteForm onInvited={() => { void loadInvites(); }} pushToast={pushToast} />
          ) : (
            <form onSubmit={handleCreateInvite} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-end">
              <div className="col-span-1 sm:col-span-2 lg:col-span-2">
                <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">
                  Email address
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="officer@campus.edu"
                  className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px] disabled:opacity-50"
                  disabled={inviting}
                />
              </div>
              <div className="col-span-1 sm:col-span-2 lg:col-span-1">
                <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">
                  Campus / Department location
                </label>
                <input
                  type="text"
                  value={campusName}
                  onChange={(e) => setCampusName(e.target.value)}
                  placeholder="e.g. Sumacab Campus"
                  className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px] disabled:opacity-50"
                  disabled={inviting}
                />
              </div>
              <div className="col-span-1 sm:col-span-1 lg:col-span-1">
                <button
                  type="submit"
                  disabled={inviting}
                  className="w-full px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold hover:bg-[#0D2135] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {inviting ? "Sending…" : "Send Invitation"}
                </button>
              </div>
            </form>
          )}
        </div>
      </section>

      {/* Pending invitations list */}
      {pendingInvites.length > 0 && (
        <section className="bg-white rounded-[16px] hairline-border overflow-hidden mt-6">
          <div className="px-5 py-3.5 hairline-b flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileText className="w-5 h-5 text-[#16324F]" />
              <h2 className="text-[15px] font-semibold text-[#0D2135]">Pending Invitations</h2>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FAFAF7] text-[#4A6580] text-[11px] font-semibold uppercase tracking-wider hairline-b">
                  <th className="py-3 px-4">Email</th>
                  <th className="py-3 px-4">{portal.isUnitary ? "Position / Permissions" : "Campus / Department location"}</th>
                  <th className="py-3 px-4">Position</th>
                  <th className="py-3 px-4">Permissions</th>
                  <th className="py-3 px-4 text-center">Status</th>
                  <th className="py-3 px-4 text-center">Created</th>
                  <th className="py-3 px-4 text-center">Expires</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[rgba(22,50,79,0.08)] text-[13px]">
                {pendingInvites.map((invite) => (
                  <tr key={invite.id} className="hover:bg-[#FAFAF7] transition-colors">
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-[#0D2135]">{invite.email}</p>
                      <p className="text-[11px] text-[#7D8EA1]">Invited by {invite.invitedBy}</p>
                    </td>
                    <td className="py-3.5 px-4 text-[#4A6580]">{invite.campusName || "Central"}</td>
                    <td className="py-3.5 px-4 text-[#4A6580]">{invite.positionTitle || "-"}</td>
                    <td className="py-3.5 px-4 text-[#4A6580]">{Array.isArray(invite.permissions) && invite.permissions.length ? invite.permissions.join(", ") : "None"}</td>
                    <td className="py-3.5 px-4 text-center">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${invite.status.toLowerCase() === "activated" ? "bg-[#EAF2EC] text-[#4F7A5A]" : "bg-[#F4F2EA] text-[#16324F]"}`}>
                        {invite.status.charAt(0).toUpperCase() + invite.status.slice(1)}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-center tabular-nums">{new Date(invite.createdAt).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" })}</td>
                    <td className="py-3.5 px-4 text-center tabular-nums">{new Date(invite.expiresAt).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" })}</td>
                    <td className="py-3.5 px-4 text-right">
                      {invite.status.toLowerCase() === "pending" && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={resending === invite.id}
                            onClick={() => handleResend(invite.id)}
                            className="px-3 py-1.5 rounded-[8px] bg-[#E7D3A1]/35 text-[#A8822F] text-[11px] font-semibold hover:bg-[#E7D3A1]/50 cursor-pointer disabled:opacity-60"
                          >
                            {resending === invite.id ? "Sending…" : "Resend"}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCancel(invite.id)}
                            className="px-3 py-1.5 rounded-[8px] bg-[#FBEAEA] text-[#A64545] text-[11px] font-semibold hover:bg-[#FDECEC] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                      {invite.status.toLowerCase() === "activated" && (
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(invite.email);
                            pushToast("Copied", `${invite.email} copied to clipboard.`, "info");
                          }}
                          className="px-3 py-1.5 rounded-[8px] bg-[#F4F2EA] text-[#16324F] text-[11px] font-semibold hover:bg-[#EAE7DC] cursor-pointer"
                        >
                          Copy Email
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ===== ACCOUNTS UNDER THE USG ===== */}
      <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
        <div className="px-5 py-3.5 hairline-b flex items-center justify-between">
          <div className="flex items-center gap-2">
            <UserX className="w-5 h-5 text-[#16324F]" />
            <h2 className="text-[15px] font-semibold text-[#0D2135]">Accounts under you</h2>
          </div>
          <div className="text-[12px] font-semibold text-[#4A6580]">
            {managedLoading ? "Loading…" : `${managed.length} account${managed.length === 1 ? "" : "s"}`}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#FAFAF7] text-[#4A6580] text-[11px] font-semibold uppercase tracking-wider hairline-b">
                <th className="py-3 px-4">Account</th>
                <th className="py-3 px-4">Kind</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgba(22,50,79,0.08)] text-[13px]">
              {managed.map((account) => {
                const suspended = account.statusLabel === "deactivated" || account.status === "suspended";
                return (
                  <tr key={account.id} className="hover:bg-[#FAFAF7] transition-colors">
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-[#0D2135]">
                        {account.displayName || account.email}
                      </p>
                      <p className="text-[11px] text-[#7D8EA1]">{account.email}</p>
                    </td>
                    <td className="py-3.5 px-4 text-[#4A6580]">
                      {portal.isUnitary ? "Central officer" : account.isUnitAccount ? "LSG council" : "USG officer"}
                      {account.unitName ? ` · ${account.unitName}` : ""}
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          suspended
                            ? "bg-[#FBEAEA] text-[#A64545]"
                            : account.status === "pending"
                              ? "bg-[#F4F2EA] text-[#16324F]"
                              : "bg-[#EAF2EC] text-[#4F7A5A]"
                        }`}
                      >
                        {account.statusLabel.charAt(0).toUpperCase() + account.statusLabel.slice(1)}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center justify-end gap-2">
                        {suspended ? (
                          <button
                            type="button"
                            disabled={reactivatingId === account.id}
                            onClick={() => void handleReactivateAccount(account)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#EAF2EC] text-[#4F7A5A] text-[11px] font-semibold hover:bg-[#DCEBE0] cursor-pointer disabled:opacity-60"
                          >
                            <Power className="w-3.5 h-3.5" />
                            {reactivatingId === account.id ? "Working…" : "Reactivate"}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setActionTarget({ account, action: "deactivate" })}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#F4F2EA] text-[#16324F] text-[11px] font-semibold hover:bg-[#EAE7DC] cursor-pointer"
                          >
                            <Power className="w-3.5 h-3.5" />
                            Deactivate
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setActionTarget({ account, action: "delete" })}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#FBEAEA] text-[#A64545] text-[11px] font-semibold hover:bg-[#FDECEC] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!managedLoading && managed.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-8 px-4 text-center text-[#7D8EA1] text-[13px]">
                    {portal.isUnitary ? "No officers invited yet. Send an invitation to add one to the central council." : "No accounts under you yet. Invite an LSG council to get started."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="px-5 py-3 hairline-t bg-[#FAFAF7] text-[11px] text-[#7D8EA1]">
          Deactivating or deleting sends a confirmation code to your own email. Nothing changes
          until that code is entered.
        </div>
      </section>

      <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
        <div className="px-5 py-3.5 hairline-b flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-[#0D2135]">Council Directory</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#FAFAF7] text-[#4A6580] text-[11px] font-semibold uppercase tracking-wider hairline-b">
                <th className="py-3 px-4">Campus / Department location</th>
                <th className="py-3 px-4">Email</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgba(22,50,79,0.08)] text-[13px]">
              {councils
                .filter((c: any) => c.type !== "usg" && activatedInviteUnitIds.has(c.id))
                .map((c: any) => (
                <tr key={c.id} className="hover:bg-[#FAFAF7] transition-colors">
                  <td className="py-3.5 px-4">
                    <p className="font-medium text-[#0D2135]">{c.campus}</p>
                  </td>
                  <td className="py-3.5 px-4 text-[#4A6580]">{c.email || "—"}</td>
                  <td className="py-3.5 px-4 text-right">
                    <span className="text-[12px] text-[#7D8EA1]">—</span>
                  </td>
                </tr>
              ))}
              {councils.filter((c: any) => c.type !== "usg" && activatedInviteUnitIds.has(c.id)).length === 0 && councils.some((c: any) => c.type !== "usg") && (
                <tr>
                  <td colSpan={3} className="py-8 px-4 text-center text-[#7D8EA1] text-[13px]">
                    {portal.isUnitary ? "No invited officers yet. Use the form above to invite one with position and permissions." : "No invited LSGs yet. Send an invitation to add one under your umbrella."}
                  </td>
                </tr>
              )}
              {councils.every((c: any) => c.type === "usg") && (
                <tr>
                  <td colSpan={3} className="py-8 px-4 text-center text-[#7D8EA1] text-[13px]">
                    {portal.isUnitary ? "One unified council — no local tier." : "No LSG councils found under your umbrella."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* ===== DANGER ZONE: DELETE MY ACCOUNT ===== */}
      <section className="bg-white rounded-[16px] border border-[#A64545]/25 overflow-hidden">
        <div className="px-5 py-3.5 hairline-b flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 text-[#A64545]" />
          <h2 className="text-[15px] font-semibold text-[#A64545]">Delete my account</h2>
        </div>
        <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <p className="text-[12px] leading-relaxed text-[#4A6580] max-w-xl">
            Deleting your account also deletes every account under you and all organization
            data. The deletion waits three days, locks every dashboard, and can be undone
            during the first two days.
          </p>
          <button
            type="button"
            onClick={() => setSelfDeleteOpen(true)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-[8px] bg-[#A64545] text-white text-[12px] font-semibold hover:bg-[#8A3434] cursor-pointer shrink-0"
          >
            <Trash2 className="w-4 h-4" />
            Delete my account
          </button>
        </div>
      </section>

      {actionTarget && (
        <AccountActionDialog
          account={actionTarget.account}
          action={actionTarget.action}
          pushToast={pushToast}
          onClose={() => setActionTarget(null)}
          onDone={(message) => {
            setActionTarget(null);
            pushToast("Account updated", message, "success");
            void loadManaged();
            void loadInvites();
            triggerRefresh();
          }}
        />
      )}

      {selfDeleteOpen && (
        <SelfDeleteDialog
          organizationName={portal.ownCouncil?.name ?? "your organization"}
          onClose={() => setSelfDeleteOpen(false)}
          onDone={() => {
            setSelfDeleteOpen(false);
            pushToast(
              "Deletion scheduled",
              "Every dashboard is locked for three days. You can undo during the first two.",
              "warning",
            );
            triggerRefresh();
          }}
        />
      )}
    </div>
  );
};

// ==================== 4. AUDIT LOG ====================
export const AuditLogPage: React.FC = () => {
  const { pushToast } = useAuth();
  const portal = usePortal();

  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [action, setAction] = useState("all");

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch("/api/audit?limit=300", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.message || "Failed to load the audit log.");
      setLogs(data.auditLog || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load the audit log.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, portal.pollTick]);

  const actions = useMemo(
    () => Array.from(new Set(logs.map((entry) => entry.action))).sort(),
    [logs],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return logs.filter((entry) => {
      if (action !== "all" && entry.action !== action) return false;
      if (!needle) return true;
      return [entry.actorName, entry.action, entry.entityType, entry.entityId, entry.summary]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [action, logs, query]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">Audit Log</h1>
          <p className="text-[13px] text-[#4A6580] mt-1">Append-only governance audit ledger of all portal actions.</p>
        </div>
        <button
          type="button"
          onClick={() => {
            void load();
            pushToast("Audit log refreshed", "Showing the latest recorded actions.", "info");
          }}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580] hover:bg-[#F4F2EA]"
        >
          <RotateCcw className="w-4 h-4" />
          Refresh
        </button>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search actor, action, or entity…"
          className="w-full sm:max-w-xs px-3 py-2 rounded-[8px] bg-white hairline-border text-[12px]"
        />
        <select
          value={action}
          onChange={(event) => setAction(event.target.value)}
          className="px-3 py-2 rounded-[8px] bg-white hairline-border text-[12px] text-[#16324F]"
        >
          <option value="all">All actions</option>
          {actions.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
        <span className="text-[11px] text-[#7D8EA1]">
          {filtered.length} of {logs.length} entries
        </span>
      </div>

      {error && (
        <div className="bg-white rounded-[16px] hairline-border p-4 text-[12px] text-[#A64545]">{error}</div>
      )}

      <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
        <div className="px-5 py-3.5 hairline-b flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-[#0D2135]">Governance Audit Trail</h2>
          {loading && <span className="text-[11px] text-[#7D8EA1]">Loading…</span>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#FAFAF7] text-[#4A6580] text-[11px] font-semibold uppercase tracking-wider hairline-b">
                <th className="py-3 px-4">Time</th>
                <th className="py-3 px-4">Actor</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Entity</th>
                <th className="py-3 px-4">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgba(22,50,79,0.08)] text-[13px]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 px-4 text-center text-[#7D8EA1] text-[13px]">
                    {loading ? "Loading the ledger…" : logs.length === 0 ? "No audit entries recorded yet." : "No entries match this filter."}
                  </td>
                </tr>
              ) : (
                filtered.map((log) => (
                  <tr key={log.id} className="hover:bg-[#FAFAF7] transition-colors">
                    <td className="py-3.5 px-4 text-[#4A6580] font-mono text-[11px]">
                      {formatDateTime(log.createdAt || new Date().toISOString())}
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-[#0D2135]">{log.actorName}</p>
                      <p className="text-[11px] text-[#7D8EA1]">{log.actorLabel ?? (log.actorRole === "usg_president" ? "USG" : "LSG")}</p>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="px-2 py-0.5 rounded-full bg-[#F4F2EA] text-[11px] font-semibold text-[#16324F]">
                        {log.action}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-[#4A6580]">
                      {log.entityType} · {log.entityId}
                    </td>
                    <td className="py-3.5 px-4 text-[#0D2135]">{log.summary}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};