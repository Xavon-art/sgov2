import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  BellRing,
  Building2,
  ChevronRight,
  Clock,
  Copy,
  Eye,
  FileText,
  Mail,
  Plus,
  ShieldCheck,
  UserPlus,
  X,
} from "lucide-react";
import { useAuth } from "../PortalContext";
import { api } from "../api";
import { StatusPill } from "../components/ui/StatusPill";

function formatShortDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-PH", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

function statusColor(status: string): string {
  switch (status.toLowerCase()) {
    case "activated":
      return "bg-[#EAF2EC] text-[#4F7A5A]";
    case "pending":
      return "bg-[#F4F2EA] text-[#16324F]";
    case "expired":
      return "bg-[#FBEAEA] text-[#A64545]";
    case "revoked":
      return "bg-[#F4F2EA] text-[#7D8EA1]";
    default:
      return "bg-[#F4F2EA] text-[#4A6580]";
  }
}

type InviteRow = {
  id: string;
  email: string;
  campusName: string;
  unitType: string;
  status: string;
  invitedBy: string;
  createdAt: string;
  activatedAt: string | null;
  expiresAt: string;
};

type UnitRow = {
  id: string;
  name: string;
  unitType: string;
};

export const InviteLSGPage: React.FC = () => {
  const { pushToast, pollTick } = useAuth();
  const navigate = useNavigate();

  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [units, setUnits] = useState<UnitRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [inviting, setInviting] = useState(false);

  // Invite form state
  const [email, setEmail] = useState("");
  const [campusName, setCampusName] = useState("");
  const [unitType, setUnitType] = useState("lsg");

  // Resend state per invite
  const [resending, setResending] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [invitesRes, unitsRes] = await Promise.all([
        api.invites.list(),
        fetch("/api/units", { cache: "no-store" }).then((r) => r.json()),
      ]);

      if (invitesRes.ok && invitesRes.invites) {
        setInvites(invitesRes.invites);
      }
      if (unitsRes && unitsRes.units) {
        setUnits(unitsRes.units);
      }
    } catch {
      pushToast("Load failed", "We could not load your umbrella data.", "error");
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  // `triggerRefresh` is stable, so depending on it never refetches. pollTick
  // changes on the 60s fallback and on invite/unit signals from PortalContext.
  useEffect(() => {
    void load();
  }, [load, pollTick]);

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
        unitType,
      });

      if (res.ok) {
        pushToast("Invitation sent", `Invite delivered to ${res.email}.`, "success");
        setEmail("");
        setCampusName("");
        setUnitType("lsg");
        void load();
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
      void load();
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
      void load();
    } catch (err) {
      pushToast("Cancel failed", err instanceof Error ? err.message : "Unable to cancel invitation.", "error");
    }
  };

  const pendingCount = invites.filter((i) => i.status.toLowerCase() === "pending").length;
  const activatedCount = invites.filter((i) => i.status.toLowerCase() === "activated").length;

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">
            Invite LSG Councils
          </h1>
          <p className="text-[13px] text-[#4A6580] mt-1">
            Invite Local Student Governments under your umbrella. Only invited LSGs appear in your
            council directory; other umbrellas' LSGs are not visible here.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate("/app/admin/councils")}
          className="px-4 py-2 rounded-[8px] bg-[#F4F2EA] hover:bg-[#EAE7DC] text-[12px] font-semibold text-[#16324F] cursor-pointer flex items-center gap-2"
        >
          <ChevronRight size={16} /> Back to Council Management
        </button>
      </div>

      {/* Summary Strip */}
      <div className="bg-[#F4F2EA] rounded-[16px] hairline-border p-5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="px-4 py-3 bg-white rounded-[12px] hairline-border">
            <p className="text-[11px] font-semibold text-[#7D8EA1] uppercase tracking-wider">Pending Invites</p>
            <p className="text-[20px] font-semibold text-[#16324F] mt-1">{pendingCount}</p>
          </div>
          <div className="px-4 py-3 bg-white rounded-[12px] hairline-border">
            <p className="text-[11px] font-semibold text-[#7D8EA1] uppercase tracking-wider">Activated LSGs</p>
            <p className="text-[20px] font-semibold text-[#4F7A5A] mt-1">{activatedCount}</p>
          </div>
          <div className="px-4 py-3 bg-white rounded-[12px] hairline-border">
            <p className="text-[11px] font-semibold text-[#7D8EA1] uppercase tracking-wider">LSG Units</p>
            <p className="text-[20px] font-semibold text-[#4A6580] mt-1">{units.length}</p>
          </div>
        </div>
      </div>

      {/* Invite Form */}
      <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
        <div className="px-5 py-3.5 hairline-b flex items-center justify-between">
          <div className="flex items-center gap-2">
            <UserPlus className="w-5 h-5 text-[#16324F]" />
            <h2 className="text-[15px] font-semibold text-[#0D2135]">Send New Invitation</h2>
          </div>
        </div>
        <div className="px-5 py-4">
          <form onSubmit={handleCreateInvite} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
            <div className="col-span-1 sm:col-span-2">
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
                Campus / Location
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
            <div className="col-span-1 lg:col-span-1">
              <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">
                Unit Type
              </label>
              <select
                value={unitType}
                onChange={(e) => setUnitType(e.target.value)}
                disabled={inviting}
                className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px] disabled:opacity-50"
              >
                <option value="lsg">LSG</option>
                <option value="campus">Campus</option>
                <option value="college">College</option>
                <option value="department">Department</option>
              </select>
            </div>
            <div className="col-span-1 sm:col-span-1">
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

      {/* Pending Invites */}
      <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
        <div className="px-5 py-3.5 hairline-b flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-[#16324F]" />
            <h2 className="text-[15px] font-semibold text-[#0D2135]">Invitations</h2>
          </div>
          <div className="text-[12px] font-semibold text-[#4A6580]">
            {pendingCount} pending · {activatedCount} activated
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#FAFAF7] text-[#4A6580] text-[11px] font-semibold uppercase tracking-wider hairline-b">
                <th className="py-3 px-4">Email</th>
                <th className="py-3 px-4">Campus / Location</th>
                <th className="py-3 px-4 text-center">Type</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4 text-center">Created</th>
                <th className="py-3 px-4 text-center">Expires</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgba(22,50,79,0.08)] text-[13px]">
              {invites.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 px-4 text-center text-[#7D8EA1] text-[13px]">
                    No invitations yet. Send your first invitation above.
                  </td>
                </tr>
              ) : (
                invites.map((invite) => (
                  <tr key={invite.id} className="hover:bg-[#FAFAF7] transition-colors">
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-[#0D2135]">{invite.email}</p>
                      <p className="text-[11px] text-[#7D8EA1]">Invited by {invite.invitedBy}</p>
                    </td>
                    <td className="py-3.5 px-4 text-[#4A6580]">{invite.campusName}</td>
                    <td className="py-3.5 px-4 text-center">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${invite.unitType === "lsg" ? "bg-[#E7D3A1]/35 text-[#A8822F]" : "bg-[#F4F2EA] text-[#4A6580]"}`}>
                        {invite.unitType.toUpperCase()}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${statusColor(invite.status)}`}>
                        {invite.status.charAt(0).toUpperCase() + invite.status.slice(1)}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-center tabular-nums">{formatShortDate(invite.createdAt)}</td>
                    <td className="py-3.5 px-4 text-center tabular-nums">{formatShortDate(invite.expiresAt)}</td>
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
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* LSG Units Under Umbrella */}
      <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
        <div className="px-5 py-3.5 hairline-b flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Building2 className="w-5 h-5 text-[#16324F]" />
            <h2 className="text-[15px] font-semibold text-[#0D2135]">LSG Units Under Your Umbrella</h2>
          </div>
          <p className="text-[12px] text-[#4A6580]">
            Only LSGs you invited (or units under your organization) appear here.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#FAFAF7] text-[#4A6580] text-[11px] font-semibold uppercase tracking-wider hairline-b">
                <th className="py-3 px-4">Unit Name</th>
                <th className="py-3 px-4 text-center">Type</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgba(22,50,79,0.08)] text-[13px]">
              {units.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 px-4 text-center text-[#7D8EA1] text-[13px]">
                    No LSG units yet. Send an invitation to create one.
                  </td>
                </tr>
              ) : (
                units.map((unit) => (
                  <tr key={unit.id} className="hover:bg-[#FAFAF7] transition-colors">
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-[#0D2135]">{unit.name}</p>
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${unit.unitType === "lsg" ? "bg-[#E7D3A1]/35 text-[#A8822F]" : "bg-[#F4F2EA] text-[#4A6580]"}`}>
                        {unit.unitType.toUpperCase()}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <span className="px-2 py-0.5 rounded-full bg-[#EAF2EC] text-[#4F7A5A] text-[11px] font-semibold">
                        Active
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => navigate(`/app/admin/councils`)}
                        className="px-3 py-1.5 rounded-[8px] bg-[#F4F2EA] text-[#16324F] text-[11px] font-semibold hover:bg-[#EAE7DC] cursor-pointer"
                      >
                        Manage
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Info card */}
      <section className="bg-[#F4F2EA] rounded-[16px] hairline-border p-5">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-[#4F7A5A] shrink-0 mt-0.5" />
          <div>
            <h3 className="text-[13px] font-semibold text-[#0D2135]">How it works</h3>
            <ul className="text-[12px] text-[#4A6580] list-disc list-inside mt-1 space-y-1">
              <li>Enter the LSG officer's email and campus/location.</li>
              <li>An invitation email is sent with an activation link.</li>
              <li>The invitee sets a password and verifies a 6-digit OTP code.</li>
              <li>Once activated, the LSG account is under your umbrella.</li>
              <li>You can only see and manage LSGs you invited — other umbrellas' LSGs are hidden.</li>
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
};
