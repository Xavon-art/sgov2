import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarRange, ChevronLeft, ChevronRight, Plus, Trash2, Wallet, X } from "lucide-react";
import { ProgressSteps } from "../ui/ProgressSteps";
import { DateSelects } from "../ui/DateSelects";
import { ConfirmDialog } from "../ui/ConfirmDialog";

type UnitOption = { unitId: string; unitName?: string; unitType?: string; campusName?: string };
type FundEvent = {
  id: string;
  title: string;
  eventDate: string;
  scope?: string;
  unitName?: string;
};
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
  eventId?: string | null;
  eventTitle?: string | null;
  eventDate?: string | null;
  releasedAt?: string | null;
  releasedAmount?: number;
  createdAt?: string;
};
type UnitTotal = { unitId: string; unitName?: string; allocated: number; itemized: number; unitemized: number };
type Payload = {
  ok?: boolean;
  totalPool?: number;
  allocatedTotal?: number;
  unallocated?: number;
  scopeFrom?: string | null;
  scopeTo?: string | null;
  events?: FundEvent[];
  entries?: FundEntry[];
  unitTotals?: UnitTotal[];
  message?: string;
};

const money = (n: number | null | undefined) =>
  `₱${Number(n ?? 0).toLocaleString("en-PH", { maximumFractionDigits: 2 })}`;
const todayIso = () => new Date().toISOString().slice(0, 10);
const signedMoney = (n: number | null | undefined) => {
  const value = Number(n ?? 0);
  return `${value < 0 ? "−" : ""}${money(Math.abs(value))}`;
};
const monthLabel = (from?: string | null, to?: string | null) => {
  if (!from && !to) return "No spend window";
  const fmt = (v?: string | null) => {
    if (!v) return "—";
    const d = new Date(`${v.slice(0, 10)}T00:00:00`);
    return Number.isNaN(d.getTime())
      ? v
      : d.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
  };
  return `${fmt(from)} → ${fmt(to)}`;
};
const dayLabel = (v?: string | null) => {
  if (!v) return "";
  const d = new Date(`${v.slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
};

export const AllocatedFundsPanel: React.FC<{
  periodId: string;
  units: UnitOption[];
  refreshKey?: number;
  onChanged: () => void;
  pushToast: (title: string, body?: string, tone?: "success" | "error" | "warning") => void;
}> = ({ periodId, units, refreshKey = 0, onChanged, pushToast }) => {
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [unitId, setUnitId] = useState("");
  const [amount, setAmount] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [note, setNote] = useState("");
  const [eventId, setEventId] = useState("");
  const [pendingRemove, setPendingRemove] = useState<FundEntry | null>(null);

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
  }, [load, refreshKey]);

  const reset = () => {
    setUnitId(""); setAmount(""); setFromDate(""); setToDate(""); setNote(""); setEventId(""); setStep(0);
  };
  const close = () => {
    setFormOpen(false);
    reset();
  };

  const pickEvent = (id: string) => {
    setEventId(id);
    const event = (data?.events ?? []).find((item) => item.id === id);
    if (!event) return;
    const day = event.eventDate.slice(0, 10);
    setFromDate(day);
    setToDate(day);
    if (!note.trim()) setNote(event.title);
  };

  const validate = () => {
    const value = Number(amount);
    if (!unitId || !Number.isFinite(value) || value <= 0) {
      pushToast("Complete the allocation", "Choose a council and enter an amount above zero.", "warning");
      return false;
    }
    if (fromDate && toDate && toDate < fromDate) {
      pushToast("Invalid spend window", "The end date cannot come before the start date.", "warning");
      return false;
    }
    const scopeFrom = data?.scopeFrom;
    const scopeTo = data?.scopeTo;
    if (scopeFrom && fromDate && fromDate < scopeFrom.slice(0, 10)) {
      pushToast("Outside the scope", `The window must start no earlier than ${dayLabel(scopeFrom)}.`, "warning");
      return false;
    }
    if (scopeTo && toDate && toDate > scopeTo.slice(0, 10)) {
      pushToast("Outside the scope", `The window must end no later than ${dayLabel(scopeTo)}.`, "warning");
      return false;
    }
    const event = (data?.events ?? []).find((item) => item.id === eventId);
    if (event) {
      const day = event.eventDate.slice(0, 10);
      if ((fromDate && day < fromDate) || (toDate && day > toDate)) {
        pushToast("Event outside the scope", "This event does not fall inside the spend window.", "warning");
        return false;
      }
    }
    return true;
  };

  const save = async () => {
    if (!validate()) return;
    setSaving(true);
    try {
      const res = await fetch("/api/budget/funds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          periodId, unitId, amount: Number(amount),
          spendFrom: fromDate || null,
          spendTo: toDate || null,
          note, eventId: eventId || null,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as Payload;
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Could not add the allocation.");
      pushToast("Allocation added", "The university pool was reduced automatically.", "success");
      close();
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
  const residual = useMemo(
    () => totals.filter((row) => Math.abs(Number(row.unitemized)) >= 0.01),
    [totals],
  );
  const poolEmpty = Number(data?.totalPool ?? 0) <= 0;
  const selectedEvent = (data?.events ?? []).find((item) => item.id === eventId);
  const scopeStart = data?.scopeFrom?.slice(0, 10) ?? "";
  const scopeFloor = scopeStart && scopeStart > todayIso() ? scopeStart : undefined;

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
          onClick={() => (formOpen ? close() : (setFormOpen(true), setStep(0)))}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-[#E7D3A1] text-[11px] font-semibold text-[#0D2135] hover:bg-[#DFC484]"
        >
          {formOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
          {formOpen ? "Cancel" : "Add allocation"}
        </button>
      </div>

      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D2135]/40 p-4">
          <div className="w-full max-w-[620px] bg-white rounded-[16px] hairline-border p-5 flex flex-col gap-4 max-h-[88vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-[15px] font-semibold text-[#0D2135]">Allocate university funds</h3>
                <p className="text-[11px] text-[#7D8EA1]">
                  {money(data?.unallocated)} available in the pool
                  {data?.scopeFrom || data?.scopeTo
                    ? ` · scope ${dayLabel(data?.scopeFrom)} – ${dayLabel(data?.scopeTo)}`
                    : ""}
                </p>
              </div>
              <button type="button" onClick={close} className="p-1 text-[#7D8EA1] hover:text-[#0D2135]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <ProgressSteps
              steps={["Council & scope", "Confirm & save"]}
              currentStep={step + 1}
              onSelectStep={(value) => setStep(Math.min(1, Math.max(0, value - 1)))}
            />

            {poolEmpty ? (
              <div className="rounded-[10px] bg-[#FBEAEA] px-3 py-2 text-[12px] text-[#A64545] flex gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>The university pool is empty. Add funds to the pool before allocating.</span>
              </div>
            ) : null}

            {step === 0 && (
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-[11px] font-semibold text-[#4A6580]">
                    Council
                    <select value={unitId} onChange={(e) => setUnitId(e.target.value)}
                      className="mt-1 w-full px-2.5 py-1.5 rounded-[6px] hairline-border text-[12px] bg-white">
                      <option value="">Select a council</option>
                      {units.map((unit) => (
                        <option key={unit.unitId} value={unit.unitId}>{unit.unitName ?? unit.campusName ?? "Council"}</option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-[11px] font-semibold text-[#4A6580]">
                    Amount (₱)
                    <input value={amount} onChange={(e) => setAmount(e.target.value)} type="number" min="0" step="0.01"
                      className="mt-1 w-full px-2.5 py-1.5 rounded-[6px] hairline-border text-[12px] bg-white" />
                  </label>
                </div>
                <label className="block text-[11px] font-semibold text-[#4A6580]">
                  Link to an event (optional)
                  <select value={eventId} onChange={(e) => pickEvent(e.target.value)}
                    className="mt-1 w-full px-2.5 py-1.5 rounded-[6px] hairline-border text-[12px] bg-white">
                    <option value="">No linked event</option>
                    {(data?.events ?? []).map((event) => (
                      <option key={event.id} value={event.id}>
                        {event.title} · {dayLabel(event.eventDate)}{event.unitName ? ` · ${event.unitName}` : ""}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[10px] font-normal text-[#7D8EA1]">Picking an event fills the spend window to that event day.</p>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <p className="text-[11px] font-semibold text-[#4A6580]">Spend from (optional)</p>
                    <DateSelects
                      label="Spend from"
                      value={fromDate}
                      onChange={setFromDate}
                      min={scopeFloor}
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold text-[#4A6580]">Spend until (optional)</p>
                    <DateSelects
                      label="Spend until"
                      value={toDate}
                      onChange={setToDate}
                      min={fromDate || scopeFloor}
                      className="mt-1"
                    />
                  </div>
                </div>
                <label className="block text-[11px] font-semibold text-[#4A6580]">
                  What is this allocation for? (optional)
                  <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="November activities, leadership summit..."
                    className="mt-1 w-full px-2.5 py-1.5 rounded-[6px] hairline-border text-[12px] bg-white" />
                </label>
              </div>
            )}

            {step === 1 && (
              <div className="flex flex-col gap-3">
                <div className="rounded-[10px] bg-[#FAFAF7] hairline-border p-4 text-[12px] text-[#4A6580] space-y-1.5">
                  <p><span className="font-semibold text-[#0D2135]">Council:</span> {units.find((u) => u.unitId === unitId)?.unitName ?? "—"}</p>
                  <p><span className="font-semibold text-[#0D2135]">Amount:</span> {money(Number(amount || 0))}</p>
                  <p><span className="font-semibold text-[#0D2135]">Spend window:</span> {monthLabel(fromDate, toDate)}</p>
                  <p><span className="font-semibold text-[#0D2135]">Linked event:</span> {selectedEvent ? `${selectedEvent.title} · ${dayLabel(selectedEvent.eventDate)}` : "None"}</p>
                  <p><span className="font-semibold text-[#0D2135]">Purpose:</span> {note || "—"}</p>
                  <p className="pt-1 text-[11px] text-[#7D8EA1]">
                    Pool after saving: {money(Math.max(0, Number(data?.unallocated ?? 0) - Number(amount || 0)))}
                  </p>
                </div>
                <p className="text-[11px] text-[#7D8EA1] flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-[#A8822F]" />
                  This amount is deducted from the university pool immediately and in real time.
                </p>
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <button type="button" onClick={step === 0 ? close : () => setStep(0)}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-[8px] bg-white hairline-border text-[11px] font-semibold text-[#4A6580] hover:bg-[#F4F2EA]">
                <ChevronLeft className="w-3.5 h-3.5" /> {step === 0 ? "Cancel" : "Back"}
              </button>
              {step === 0 ? (
                <button type="button" onClick={() => validate() && setStep(1)} disabled={poolEmpty}
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-[8px] bg-[#E7D3A1] text-[11px] font-semibold text-[#0D2135] hover:bg-[#DFC484] disabled:opacity-50">
                  Continue <ChevronRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button type="button" onClick={() => void save()} disabled={saving || poolEmpty}
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-[8px] bg-[#E7D3A1] text-[11px] font-semibold text-[#0D2135] hover:bg-[#DFC484] disabled:opacity-50">
                  {saving ? "Saving…" : "Confirm & allocate"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {loading ? (
        <p className="px-5 py-8 text-center text-[12px] text-[#7D8EA1]">Loading allocated funds…</p>
      ) : entries.length === 0 && residual.length === 0 ? (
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
                <th className="text-left font-semibold px-3 py-2.5">Purpose / event</th>
                <th className="text-right font-semibold px-5 py-2.5">Action</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id} className={`border-t border-[rgba(22,50,79,0.06)] align-top ${entry.releasedAt ? "bg-[#FAFAF7]" : ""}`}>
                  <td className="px-5 py-3">
                    <p className="font-semibold text-[#0D2135]">{entry.unitName ?? "Council"}</p>
                    <p className="text-[11px] text-[#7D8EA1]">{[entry.campusName, entry.unitType].filter(Boolean).join(" · ") || "—"}</p>
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums text-[#0D2135]">{money(entry.amount)}</td>
                  <td className="px-3 py-3 text-[#4A6580]">
                    <p>{monthLabel(entry.spendFrom, entry.spendTo)}</p>
                    {entry.releasedAt ? (
                      <p className="text-[10px] text-[#4F7A5A]">Returned {money(entry.releasedAmount)} to pool</p>
                    ) : null}
                  </td>
                  <td className="px-3 py-3 text-[#4A6580]">
                    <p>{entry.note || "—"}</p>
                    {entry.eventTitle ? (
                      <p className="text-[10px] text-[#7D8EA1] inline-flex items-center gap-1 mt-0.5">
                        <CalendarRange className="w-3 h-3" /> {entry.eventTitle} · {dayLabel(entry.eventDate)}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-5 py-3 text-right">
                    {!entry.releasedAt ? (
                      <button type="button" onClick={() => setPendingRemove(entry)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] bg-[#FBEAEA] text-[11px] font-semibold text-[#A64545] hover:bg-[#F7DADA]">
                        <Trash2 className="w-3 h-3" /> Remove
                      </button>
                    ) : <span className="text-[10px] text-[#7D8EA1]">Closed</span>}
                  </td>
                </tr>
              ))}

              {residual.map((row) => (
                <tr key={`residual-${row.unitId}`} className="border-t border-[rgba(22,50,79,0.06)] align-top bg-[#FAFAF7]">
                  <td className="px-5 py-3">
                    <p className="font-semibold text-[#0D2135]">{row.unitName ?? "Council"}</p>
                    <p className="text-[11px] text-[#7D8EA1]">
                      {Number(row.unitemized) < 0 ? "Adjustment from a manual set or bulk edit" : "Other allocations (bulk / adjustment)"}
                    </p>
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums text-[#0D2135]">{signedMoney(row.unitemized)}</td>
                  <td className="px-3 py-3 text-[#7D8EA1]" colSpan={3}>
                    {Number(row.unitemized) < 0 ? "Reconciles the tranches above with the current allocation" : "Not itemized with a spend window"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="px-5 py-3 text-[10px] text-[#7D8EA1] flex items-center gap-1.5 border-t border-[rgba(22,50,79,0.08)]">
        <AlertTriangle className="w-3 h-3 text-[#A8822F]" />
        Allocations deduct from the university pool in real time. Unspent balance from a closed spend window returns to the pool.
      </p>

      <ConfirmDialog
        open={Boolean(pendingRemove)}
        title="Remove this allocation?"
        message={
          pendingRemove
            ? `${money(pendingRemove.amount)} allocated to ${pendingRemove.unitName ?? "this council"} will return to the university pool.`
            : ""
        }
        confirmLabel="Remove allocation"
        destructive
        onCancel={() => setPendingRemove(null)}
        onConfirm={async () => {
          if (!pendingRemove) return;
          const target = pendingRemove;
          setPendingRemove(null);
          await remove(target);
        }}
      />
    </section>
  );
};
