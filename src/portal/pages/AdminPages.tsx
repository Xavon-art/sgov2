import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";
import {
  BellRing,
  Building2,
  ChevronRight,
  Clock,
  Copy,
  Eye,
  FileCheck2,
  FileText,
  ListChecks,
  Mail,
  Megaphone,
  Plus,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  X,
} from "lucide-react";
import { useAuth, usePortal, useScope } from "../PortalContext";
import type { AppOutletContext } from "../AppLayout";
import type { AlertSettings, ComplianceRow, PublicUser, UserRole } from "../sourceDomain";
import { api } from "../api";
import type { AuditLogEntry } from "../sourceDomain";
import { StatusPill } from "../components/ui/StatusPill";
import { SummaryStrip } from "../components/ui/SummaryStrip";
import { AiBadge } from "../components/ui/AiBadge";

function formatPhp(n: number): string {
  return `₱${n.toLocaleString("en-PH")}`;
}

function formatShortDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
  } catch {
    return iso;
  }
}

// ==================== 1. COMPLIANCE SCORECARD ====================
export const CompliancePage: React.FC = () => {
  const { pushToast, triggerRefresh } = useAuth();
  const portal = usePortal();
  const { setViewingCouncilId, can } = useScope();
  const navigate = useNavigate();

  const [rows, setRows] = useState<ComplianceRow[]>([]);
  const [remindRow, setRemindRow] = useState<ComplianceRow | null>(null);
  const [remindMessage, setRemindMessage] = useState("");
  const [sendingReminder, setSendingReminder] = useState(false);

  const loadCompliance = useCallback(async () => {
    try {
      const res = await fetch("/api/compliance", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load compliance");
      const data = await res.json();
      const allRows = data.compliance || [];

      // Build set of activated invite unitIds so we only show LSGs this USG invited
      let activatedInviteUnitIds: Set<string> = new Set();
      try {
        const invitesRes = await api.invites.list();
        if (invitesRes.ok && invitesRes.invites) {
          activatedInviteUnitIds = new Set(
            invitesRes.invites
              .filter((i: any) => i.status.toLowerCase() === "activated" && i.unitId)
              .map((i: any) => i.unitId)
          );
        }
      } catch {
        // Invite list is optional — show all compliance rows if it fails
      }

      const filteredRows = activatedInviteUnitIds.size > 0
        ? allRows.filter((row: any) => activatedInviteUnitIds.has(row.councilId))
        : allRows;
      setRows(filteredRows);
    } catch {
      // handled gracefully
    }
  }, []);

  useEffect(() => {
    loadCompliance();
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
      if (!res.ok) throw new Error("Failed to send reminder");
      pushToast("Reminder sent", `${remindRow.councilName} was notified.`, "success");
      setRemindRow(null);
      setRemindMessage("");
      triggerRefresh();
    } catch (err) {
      pushToast("Reminder failed", err instanceof Error ? err.message : "Unable to send reminder.", "error");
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
        caption="Compliance score based on submissions, budgets, and liquidation status."
      />

      <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
        <div className="px-5 py-3.5 hairline-b flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-[15px] font-semibold text-[#0D2135]">Council Compliance</h2>
          </div>
          <div className="flex items-center gap-2">
            {rows.length > 0 && (
              <button
                type="button"
                onClick={() => pushToast("Broadcast", "Reminder broadcast coming in next release.", "info")}
                className="px-3 py-1.5 rounded-[8px] bg-[#16324F] hover:bg-[#0D2135] text-white text-[12px] font-semibold cursor-pointer"
              >
                Remind All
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
                    No compliance data available.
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
                      <button
                        type="button"
                        onClick={() => openRemindModal(row)}
                        className="px-3 py-1.5 rounded-[8px] bg-[#F4F2EA] hover:bg-[#EAE7DC] text-[12px] font-semibold text-[#16324F] cursor-pointer"
                      >
                        Remind
                      </button>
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
  const { can } = useScope();
  const navigate = useNavigate();

  const [settings, setSettings] = useState<AlertSettings>({
    verificationStuckDays: 5,
    liquidationOverdueDays: 7,
    upcomingDeadlineDays: 3,
  });
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/alerts", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load alerts");
      const data = await res.json();
      if (data.settings) setSettings(data.settings);
    } catch {
      // handled gracefully
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const alerts = useMemo(() => {
    const items: Array<{
      id: string;
      category: string;
      severity: "high" | "medium";
      councilId: string;
      councilName: string;
      title: string;
      detail: string;
      linkPath: string;
    }> = [];
    portal.councils.forEach((c: any) => {
      const bud = portal.budgets.find((b: any) => b.councilId === c.id);
      if (bud && bud.liquidationOverdueDays > 0) {
        items.push({
          id: `liq-${c.id}`,
          category: "liquidation_overdue",
          severity: "high",
          councilId: c.id,
          councilName: c.name,
          title: "Liquidation overdue",
          detail: `${bud.liquidationOverdueDays} days since last liquidation`,
          linkPath: "/app/budget",
        });
      }
    });
    const stuck = portal.submissions.filter((s: any) => s.status === "In Verification");
    stuck.forEach((s) => {
      items.push({
        id: `verif-${s.id}`,
        category: "verification_stuck",
        severity: "medium",
        councilId: s.councilId,
        councilName: portal.councils.find((c: any) => c.id === s.councilId)?.name || s.councilId,
        title: "Verification stuck",
        detail: `"${s.title}" has been in verification for several days`,
        linkPath: `/app/verification/${s.id}`,
      });
    });
    return items;
  }, [portal.councils, portal.budgets, portal.submissions]);

  const updateSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch("/api/alerts/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      if (!res.ok) throw new Error("Failed to update settings");
      pushToast("Alert settings updated", "Thresholds saved successfully.", "success");
      triggerRefresh();
    } catch (err) {
      pushToast("Update failed", err instanceof Error ? err.message : "Unable to save settings.", "error");
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">SLA Alerts</h1>
          <p className="text-[13px] text-[#4A6580] mt-1">Alert thresholds, broadcasts, and sentiment analysis.</p>
        </div>
        {can.broadcastAnnouncement && (
          <button
            type="button"
            onClick={() => pushToast("Broadcast", "Announcement broadcast coming in next release.", "info")}
            className="px-4 py-2 rounded-[8px] bg-[#E7D3A1] hover:bg-[#DFC484] text-[#0D2135] text-[12px] font-semibold cursor-pointer"
          >
            <Megaphone className="w-4 h-4 mr-2" />
            Broadcast
          </button>
        )}
      </div>

      <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
        <div className="px-5 py-4">
          <h2 className="text-[15px] font-semibold text-[#0D2135]">Active Alerts</h2>
          <p className="text-[12px] text-[#4A6580] mt-1">Live compliance and SLA alerts across all councils.</p>
        </div>
        <div className="divide-y divide-[rgba(22,50,79,0.08)]">
          {alerts.length === 0 ? (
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
                      {alert.councilName} · {alert.detail}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(alert.linkPath)}
                  className="text-[12px] font-semibold text-[#16324F] hover:underline cursor-pointer"
                >
                  View →
                </button>
              </div>
            ))
          )}
        </div>
      </section>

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
            disabled={loading}
            className="col-span-1 sm:col-span-3 px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold hover:bg-[#0D2135] cursor-pointer disabled:opacity-60"
          >
            {loading ? "Saving…" : "Save Thresholds"}
          </button>
        </form>
      </section>
    </div>
  );
};

// ==================== 3. COUNCIL MANAGEMENT ====================
export const CouncilManagementPage: React.FC = () => {
  const { pushToast } = useAuth();
  const portal = usePortal();
  const { isUsg } = useScope();

  const councils = portal.councils;
  const users: PublicUser[] = [];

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
    if (!email.trim() || !campusName.trim()) {
      pushToast("Missing fields", "Please enter both email and campus/location.", "error");
      return;
    }
    setInviting(true);
    try {
      const res = await api.invites.create({
        email: email.trim(),
        campusName: campusName.trim(),
        unitType: "lsg",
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

  const handleVerify = async (userId: string, decision: "approve" | "reject", reason?: string) => {
    try {
      const res = await fetch(`/api/users/${encodeURIComponent(userId)}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, reason }),
      });
      if (!res.ok) throw new Error("Verification failed");
      pushToast(
        decision === "approve" ? "Account verified" : "Account declined",
        `User ${decision === "approve" ? "activated" : "declined"}.`,
        "success"
      );
    } catch (err) {
      pushToast("Verification failed", err instanceof Error ? err.message : "Unable to process verification.", "error");
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">Council Management</h1>
          <p className="text-[13px] text-[#4A6580] mt-1">Pending account verification, council directory, LSG invitations, and role control.</p>
        </div>
      </div>

      {/* ===== INVITE LSG SECTION ===== */}
      <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
        <div className="px-5 py-3.5 hairline-b flex items-center justify-between">
          <div className="flex items-center gap-2">
            <UserPlus className="w-5 h-5 text-[#16324F]" />
            <h2 className="text-[15px] font-semibold text-[#0D2135]">Invite LSG Council</h2>
          </div>
          <div className="text-[12px] font-semibold text-[#4A6580]">
            {pendingInvites.length} pending
          </div>
        </div>
        <div className="px-5 py-4">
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
                  <th className="py-3 px-4">Campus / Department location</th>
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
                    <td className="py-3.5 px-4 text-[#4A6580]">{invite.campusName}</td>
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
                    {isUsg && (
                      <button
                        type="button"
                        onClick={() => pushToast("View", `Opening ${c.name} management...`, "info")}
                        className="px-3 py-1.5 rounded-[8px] bg-[#F4F2EA] hover:bg-[#EAE7DC] text-[12px] font-semibold text-[#16324F] cursor-pointer"
                      >
                        Manage
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {councils.filter((c: any) => c.type !== "usg" && activatedInviteUnitIds.has(c.id)).length === 0 && councils.some((c: any) => c.type !== "usg") && (
                <tr>
                  <td colSpan={3} className="py-8 px-4 text-center text-[#7D8EA1] text-[13px]">
                    No invited LSGs yet. Send an invitation to add one under your umbrella.
                  </td>
                </tr>
              )}
              {councils.every((c: any) => c.type === "usg") && (
                <tr>
                  <td colSpan={3} className="py-8 px-4 text-center text-[#7D8EA1] text-[13px]">
                    No LSG councils found under your umbrella.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

// ==================== 4. AUDIT LOG ====================
export const AuditLogPage: React.FC = () => {
  const { pushToast } = useAuth();
  const portal = usePortal();

  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/audit", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load audit log");
      const data = await res.json();
      setLogs(data.auditLog || []);
    } catch {
      // handled gracefully
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">Audit Log</h1>
          <p className="text-[13px] text-[#4A6580] mt-1">Append-only governance audit ledger of all portal actions.</p>
        </div>
      </div>

      <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
        <div className="px-5 py-3.5 hairline-b flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-[#0D2135]">Governance Audit Trail</h2>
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
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 px-4 text-center text-[#7D8EA1] text-[13px]">
                    No audit entries recorded yet.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#FAFAF7] transition-colors">
                    <td className="py-3.5 px-4 text-[#4A6580] font-mono text-[11px]">
                      {formatShortDate(log.createdAt || new Date().toISOString())}
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-[#0D2135]">{log.actorName}</p>
                      <p className="text-[11px] text-[#7D8EA1]">{log.actorRole}</p>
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