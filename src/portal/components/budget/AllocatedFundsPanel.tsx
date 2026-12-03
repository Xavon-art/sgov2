import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Plus, Trash2, Wallet, X } from "lucide-react";

type UnitOption = { unitId: string; unitName?: string; unitType?: string; campusName?: string };

type FundEntry = {
  id: string;
  unitId: string;
  unitName?: string;
  unitType?: string;
  campusName?: string;
  amount: number;
  spendFrom?: string | null;
  spendTo?: string | null;
  note?: string;
  createdAt?: string;
};

type UnitTotal = {
  unitId: string;
  unitName?: string;
  allocated: number;
  itemized: number;
  unitemized: number;
};

type Payload = {
  ok?: boolean;
  totalPool?: number;
  allocatedTotal?: number;
  unallocated?: number;
  entries?: FundEntry[];
  unitTotals?: UnitTotal[];
  message?: string;
};

const money = (n: number | null | undefined) =>
  `₱${Number(n ?? 0).toLocaleString("en-PH", { maximumFractionDigits: 2 })}`;

/** A residual can be negative when USG adjusts the aggregate downward. */
const signedMoney = (n: number | null | undefined) => {
  const value = Number(n ?? 0);
  return `${value < 0 ? "−" : ""}${money(Math.abs(value))}`;
};

const lastDay = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  if (!y || !m) return "";
  return `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`;
};

const monthLabel = (from?: string | null, to?: string | null) => {
  if (!from && !to) return "No spend window";
  const fmt = (v?: string | null) =>
    v ? new Date(`${v}T00:00:00`).toLocaleDateString("en-PH", { month: "short", year: "numeric" }) : "—";
  return `${fmt(from)} → ${fmt(to)}`;
};

export const AllocatedFundsPanel: React.FC<{
  periodId: string;
  units: UnitOption[];
  onChanged: () => void;
  pushToast: (title: string, body?: string, tone?: "success" | "error" | "warning") => void;
}> = ({ periodId, units, onChanged, pushToast }) => {
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [unitId, setUnitId] = useState("");
  const [amount, setAmount] = useState("");
  const [fromMonth, setFromMonth] = useState("");
  const [toMonth, setToMonth] = useState("");
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/budget/funds?periodId=${encodeURIComponent(periodId)}`, {
        cache: "no-store",
      });
      const payload = (await res.json().catch(() => ({}))) as Payload;
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Unable to load allocated funds.");
      setData(payload);
    } catch (error) {
      pushToast("Could not load allocated funds", error instanceof Error ? error.message : "Please try again.", "error");
    } finally {
      setLoading(false);
    }
  }, [periodId, pushToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    const value = Number(amount);
    if (!unitId || !Number.isFinite(value) || value <= 0) {
      pushToast("Enter a council and amount", "Choose a council and type an amount above zero.", "warning");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/budget/funds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          periodId, unitId, amount: value,
          spendFrom: fromMonth ? `${fromMonth}-01` : null,
          spendTo: toMonth ? lastDay(toMonth) : null,
          note,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as Payload;
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Could not add the allocation.");
      pushToast("Allocation added", "The university pool was reduced automatically.", "success");
      setUnitId(""); setAmount(""); setFromMonth(""); setToMonth(""); setNote("");
      setFormOpen(false);
      await load();
      onChanged();
    } catch (error) {
      pushToast("Could not add allocation", error instanceof Error ? error.message : "Please try again.", "error");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (entry: FundEntry) => {
    try {
      const res = await fetch(`/api/budget/funds?id=${encodeURIComponent(entry.id)}`, { method: "DELETE" });
      const payload = (await res.json().catch(() => ({}))) as Payload;
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Could not remove the allocation.");
      pushToast("Allocation removed", `${money(entry.amount)} returned to the pool.`, "success");
      await load();
      onChanged();
    } catch (error) {
      pushToast("Could not remove allocation", error instanceof Error ? error.message : "Please try again.", "error");
    }
  };

  const entries = data?.entries ?? [];
  const totals = data?.unitTotals ?? [];
  const unitemized = useMemo(
    () => totals.filter((row) => Math.abs(Number(row.unitemized)) >= 0.01),
    [totals],
  );

  return (
    <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
      <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3 border-b border-[rgba(22,50,79,0.08)]">
        <div>
          <h2 className="text-[15px] font-semibold text-[#0D2135]">Allocated funds</h2>
          <p className="text-[11px] text-[#7D8EA1]">
            {money(data?.allocatedTotal)} allocated of {money(data?.totalPool)} · {money(data?.unallocated)} left in the pool
          </p>
        </div>
        <button
          type="button"
          onClick={() => setFormOpen((open) => !open)}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-[#E7D3A1] text-[11px] font-semibold text-[#0D2135] hover:bg-[#DFC484]"
        >
          {formOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
          {formOpen ? "Cancel" : "Add allocation"}
        </button>
      </div>

      {formOpen && (
        <form onSubmit={add} className="px-5 py-4 border-b border-[rgba(22,50,79,0.08)] bg-[#FAFAF7] flex flex-col gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="block text-[11px] font-semibold text-[#4A6580]">
              Council
              <select value={unitId} onChange={(e) => setUnitId(e.target.value)}
                className="mt-1 w-full px-2.5 py-1.5 rounded-[6px] hairline-border text-[12px] bg-white">
                <option value="">Select a council</option>
                {units.map((unit) => (
                  <option key={unit.unitId} value={unit.unitId}>
                    {unit.unitName ?? unit.campusName ?? "Council"}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-[11px] font-semibold text-[#4A6580]">
              Amount (₱)
              <input value={amount} onChange={(e) => setAmount(e.target.value)} type="number" min="0" step="0.01"
                className="mt-1 w-full px-2.5 py-1.5 rounded-[6px] hairline-border text-[12px] bg-white" />
            </label>
            <label className="block text-[11px] font-semibold text-[#4A6580]">
              Spend from (optional)
              <input value={fromMonth} onChange={(e) => setFromMonth(e.target.value)} type="month"
                className="mt-1 w-full px-2.5 py-1.5 rounded-[6px] hairline-border text-[12px] bg-white" />
            </label>
            <label className="block text-[11px] font-semibold text-[#4A6580]">
              Spend until (optional)
              <input value={toMonth} onChange={(e) => setToMonth(e.target.value)} type="month"
                className="mt-1 w-full px-2.5 py-1.5 rounded-[6px] hairline-border text-[12px] bg-white" />
            </label>
          </div>
          <label className="block text-[11px] font-semibold text-[#4A6580]">
            What is this allocation for? (optional)
            <input value={note} onChange={(e) => setNote(e.target.value)}
              placeholder="November activities, leadership summit..."
              className="mt-1 w-full px-2.5 py-1.5 rounded-[6px] hairline-border text-[12px] bg-white" />
          </label>
          <div className="flex justify-end">
            <button type="submit" disabled={saving}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[8px] bg-[#E7D3A1] text-[11px] font-semibold text-[#0D2135] hover:bg-[#DFC484] disabled:opacity-50">
              {saving ? "Adding…" : "Add to pool"}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="px-5 py-8 text-center text-[12px] text-[#7D8EA1]">Loading allocated funds…</p>
      ) : entries.length === 0 && unitemized.length === 0 ? (
        <div className="px-5 py-8 text-center">
          <Wallet className="w-7 h-7 mx-auto text-[#C9A24B]" />
          <p className="mt-2 text-[12px] text-[#7D8EA1]">No funds have been allocated yet.</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead className="bg-[#FAFAF7] text-[#7D8EA1]">
              <tr>
                <th className="text-left font-semibold px-5 py-2.5">Council</th>
                <th className="text-right font-semibold px-3 py-2.5">Amount</th>
                <th className="text-left font-semibold px-3 py-2.5">Spend window</th>
                <th className="text-left font-semibold px-3 py-2.5">Purpose</th>
                <th className="text-right font-semibold px-5 py-2.5">Action</th>
              </tr>
            </thead>
            <tbody>

              {entries.map((entry) => (
                <tr key={entry.id} className="border-t border-[rgba(22,50,79,0.06)] align-top">
                  <td className="px-5 py-3">
                    <p className="font-semibold text-[#0D2135]">{entry.unitName ?? "Council"}</p>
                    <p className="text-[11px] text-[#7D8EA1]">
                      {[entry.campusName, entry.unitType].filter(Boolean).join(" · ") || "—"}
                    </p>
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums text-[#0D2135]">{money(entry.amount)}</td>
                  <td className="px-3 py-3 text-[#4A6580]">{monthLabel(entry.spendFrom, entry.spendTo)}</td>
                  <td className="px-3 py-3 text-[#4A6580]">{entry.note || "—"}</td>
                  <td className="px-5 py-3 text-right">
                    <button type="button" onClick={() => void remove(entry)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] bg-[#FBEAEA] text-[11px] font-semibold text-[#A64545] hover:bg-[#F7DADA]">
                      <Trash2 className="w-3 h-3" /> Remove
                    </button>
                  </td>
                </tr>
              ))}

              {unitemized.map((row) => (
                <tr key={`unitemized-${row.unitId}`} className="border-t border-[rgba(22,50,79,0.06)] align-top bg-[#FAFAF7]">
                  <td className="px-5 py-3">
                    <p className="font-semibold text-[#0D2135]">{row.unitName ?? "Council"}</p>
                    <p className="text-[11px] text-[#7D8EA1]">
                      {Number(row.unitemized) < 0
                        ? "Adjustment from a manual set or bulk edit"
                        : "Other allocations (bulk / adjustment)"}
                    </p>
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums text-[#0D2135]">{signedMoney(row.unitemized)}</td>
                  <td className="px-3 py-3 text-[#7D8EA1]" colSpan={3}>
                    {Number(row.unitemized) < 0
                      ? "Reconciles the tranches above with the current allocation"
                      : "Not itemized with a spend window"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {totals.length > 0 && (
        <div className="px-5 py-3 border-t border-[rgba(22,50,79,0.08)] bg-[#FAFAF7] flex flex-wrap gap-x-6 gap-y-1 text-[11px] text-[#4A6580]">
          {totals.map((row) => (
            <span key={row.unitId}>
              <span className="font-semibold text-[#0D2135]">{row.unitName ?? "Council"}:</span>{" "}
              {money(row.allocated)}
            </span>
          ))}
        </div>
      )}

      <p className="px-5 py-3 text-[10px] text-[#7D8EA1] flex items-center gap-1.5">
        <AlertTriangle className="w-3 h-3 text-[#A8822F]" />
        Adding an allocation deducts from the university pool automatically.
      </p>
    </section>
  );
};
