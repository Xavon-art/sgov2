import React, { useState } from "react";
import { api } from "../api";

export const NEUST_COUNCIL_POSITIONS = [
  "President",
  "Vice President",
  "Secretary",
  "Treasurer",
  "Auditor",
  "Public Information Officer",
  "Sergeant-at-Arms",
  "Business Manager",
  "Committee Chair",
  "Representative",
  "Faculty Adviser",
  "Other (type below)",
] as const;

export const PERMISSION_MODULES = [
  { key: "budget", label: "Budget (pool / requests / liquidations)" },
  { key: "submissions", label: "Submissions / Requirements / Tasks / Events" },
  { key: "org", label: "Org chart / Structure & invites / Users" },
  { key: "settings", label: "Settings / Profile / Org profile" },
] as const;

type Level = "none" | "read" | "write";
type Levels = Record<string, Level>;

const DEFAULT_LEVELS: Levels = {
  budget: "none",
  submissions: "read",
  org: "none",
  settings: "none",
};

function grantsFor(levels: Levels): string[] {
  const out: string[] = [];
  for (const m of PERMISSION_MODULES) {
    const level = levels[m.key] || "none";
    if (level === "read") out.push(m.key + ".read");
    if (level === "write") out.push(m.key + ".read", m.key + ".write");
  }
  if (levels.org === "write") out.push("can_invite");
  return Array.from(new Set(out));
}

export type UnitaryInviteFormProps = {
  onInvited: () => void;
  pushToast: (title: string, detail?: string, tone?: "success" | "error" | "warning" | "info") => void;
};

export const UnitaryInviteForm: React.FC<UnitaryInviteFormProps> = ({ onInvited, pushToast }) => {
  const [email, setEmail] = useState("");
  const [position, setPosition] = useState<string>("Secretary");
  const [customPosition, setCustomPosition] = useState("");
  const [levels, setLevels] = useState<Levels>(DEFAULT_LEVELS);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const pos = position === "Other (type below)" ? customPosition.trim() : position;
    if (!email.trim() || !pos) {
      pushToast("Missing fields", "Enter an email and a position.", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await api.invites.create({
        email: email.trim(),
        campusName: "",
        unitType: "council",
        positionTitle: pos,
        permissions: grantsFor(levels),
      });
      if (!res.ok) throw new Error(res.message || "Could not send invitation.");
      pushToast("Invitation sent", "Invite delivered to " + res.email + ".", "success");
      setEmail("");
      setCustomPosition("");
      setLevels(DEFAULT_LEVELS);
      onInvited();
    } catch (err) {
      pushToast("Invite failed", err instanceof Error ? err.message : "Unable to send invitation.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">Email address</label>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="officer@neust.edu.ph" disabled={busy}
            className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px]" />
        </div>
        <div>
          <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">Position</label>
          <select value={position} onChange={(e) => setPosition(e.target.value)} disabled={busy}
            className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px]">
            {NEUST_COUNCIL_POSITIONS.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </div>
      </div>
      {position === "Other (type below)" && (
        <div>
          <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">Custom position</label>
          <input type="text" value={customPosition} onChange={(e) => setCustomPosition(e.target.value)} placeholder="Type the position title" disabled={busy}
            className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px]" />
        </div>
      )}
      <div>
        <p className="text-[12px] font-semibold text-[#0D2135] mb-2">Permissions (GitHub-style scopes)</p>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead>
              <tr className="bg-[#FAFAF7] text-[#4A6580] text-[11px] uppercase tracking-wider hairline-b">
                <th className="py-2 px-3">Module</th>
                <th className="py-2 px-3 text-center">None</th>
                <th className="py-2 px-3 text-center">Read</th>
                <th className="py-2 px-3 text-center">Read-Write</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgba(22,50,79,0.08)]">
              {PERMISSION_MODULES.map((m) => (
                <tr key={m.key}>
                  <td className="py-2 px-3 text-[#0D2135]">{m.label}</td>
                  {(["none", "read", "write"] as Level[]).map((level) => (
                    <td key={level} className="py-2 px-3 text-center">
                      <input type="radio" name={"perm-" + m.key} checked={(levels[m.key] || "none") === level}
                        onChange={() => setLevels((prev) => ({ ...prev, [m.key]: level }))} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <button type="submit" disabled={busy}
        className="self-start px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold hover:bg-[#0D2135] cursor-pointer disabled:opacity-60">
        {busy ? "Sending..." : "Send Invitation"}
      </button>
    </form>
  );
};
