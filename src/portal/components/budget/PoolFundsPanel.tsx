import React, { useCallback, useEffect, useState } from "react";
import { FileText, Plus, RefreshCw, Trash2, Wallet, X } from "lucide-react";
import { uploadDocument } from "../../upload";
import { DateSelects } from "../ui/DateSelects";
import { ConfirmDialog } from "../ui/ConfirmDialog";

type DepositFile = {
  id: string;
  storagePath: string;
  name: string;
  mimeType?: string;
  sizeBytes?: number;
  createdAt?: string;
};
type Deposit = {
  id: string;
  amount: number;
  note?: string;
  spendFrom?: string | null;
  spendTo?: string | null;
  recordedAt?: string;
  recordedBy?: string | null;
  files?: DepositFile[];
};
type Payload = { ok?: boolean; deposits?: Deposit[]; message?: string };

const MAX_BYTES = 26214400;
const money = (n: number | null | undefined) =>
  `₱${Number(n ?? 0).toLocaleString("en-PH", { maximumFractionDigits: 2 })}`;
const when = (v?: string | null) => {
  if (!v) return "—";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
};

export const PoolFundsPanel: React.FC<{
  periodId: string;
  refreshKey?: number;
  pushToast: (title: string, body?: string, tone?: "success" | "error" | "warning") => void;
  onChanged: () => void;
}> = ({ periodId, refreshKey = 0, pushToast, onChanged }) => {
  const [deposits, setDeposits] = useState<Deposit[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [pendingFile, setPendingFile] = useState<{ depositId: string; file: DepositFile } | null>(null);
  const [pendingDrain, setPendingDrain] = useState<Deposit | null>(null);
  const [drainAll, setDrainAll] = useState(false);
  const [drainPhrase, setDrainPhrase] = useState("");
  const [drainReason, setDrainReason] = useState("");
  const [draining, setDraining] = useState(false);

  const openDrain = (deposit: Deposit) => {
    setPendingDrain(deposit);
    setDrainAll(false);
    setDrainPhrase("");
    setDrainReason("");
  };
  const openDrainAll = () => {
    setPendingDrain(null);
    setDrainAll(true);
    setDrainPhrase("");
    setDrainReason("");
  };
  const closeDrain = () => {
    setPendingDrain(null);
    setDrainAll(false);
    setDrainPhrase("");
    setDrainReason("");
  };
  const phraseOk = drainPhrase.trim().toLowerCase().replace(/\s+/g, " ") === "drain funds";
  const reasonOk = drainReason.trim().length >= 5;
  const canDrain = Boolean(pendingDrain || drainAll) && phraseOk && reasonOk && !draining;
  const drainTotal = deposits.reduce((sum, d) => sum + Number(d.amount ?? 0), 0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/budget/deposits?periodId=${encodeURIComponent(periodId)}`, { cache: "no-store" });
      const payload = (await res.json().catch(() => ({}))) as Payload;
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Unable to load pool funds.");
      setDeposits(payload.deposits ?? []);
    } catch (error) {
      pushToast("Could not load pool funds", error instanceof Error ? error.message : "Please try again.", "error");
    } finally {
      setLoading(false);
    }
  }, [periodId, pushToast]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      pushToast("Enter an amount", "The fund source must be greater than zero.", "warning");
      return;
    }
    if (fromDate && toDate && toDate < fromDate) {
      pushToast("Invalid scope", "The end date cannot come before the start date.", "warning");
      return;
    }
    if (file && file.size > MAX_BYTES) {
      pushToast("File too large", "Supporting documents are limited to 25 MB each.", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/budget/deposits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          periodId, amount: value, note,
          spendFrom: fromDate || null,
          spendTo: toDate || null,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as Payload & { id?: string };
      if (!res.ok || !payload.ok || !payload.id) throw new Error(payload.message ?? "Could not add funds.");

      if (file) {
        const doc = await uploadDocument(file, payload.id, "pool-doc");
        const attached = await fetch(`/api/budget/deposits/${encodeURIComponent(payload.id)}/files`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            storagePath: doc.storagePath, originalName: doc.name,
            mimeType: doc.mime, sizeBytes: doc.size,
          }),
        });
        const attachedPayload = (await attached.json().catch(() => ({}))) as Payload;
        if (!attached.ok || !attachedPayload.ok) throw new Error(attachedPayload.message ?? "Funds saved, but the document failed to attach.");
      }
      pushToast("Funds added", `${money(value)} is now available in the university pool.`, "success");
      setAmount(""); setNote(""); setFromDate(""); setToDate(""); setFile(null); setOpen(false);
      await load();
      onChanged();
    } catch (error) {
      pushToast("Could not add funds", error instanceof Error ? error.message : "Please try again.", "error");
    } finally {
      setBusy(false);
    }
  };

  const removeFile = async (depositId: string, fileId: string) => {
    try {
      const res = await fetch(`/api/budget/deposits/${encodeURIComponent(depositId)}/files?fileId=${encodeURIComponent(fileId)}`, {
        method: "DELETE",
      });
      const payload = (await res.json().catch(() => ({}))) as Payload;
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Could not remove the document.");
      await load();
    } catch (error) {
      pushToast("Could not remove document", error instanceof Error ? error.message : "Please try again.", "error");
    }
  };

  const drainDeposit = async (depositId: string, reason: string) => {
    setDraining(true);
    try {
      const res = await fetch(`/api/budget/deposits/${encodeURIComponent(depositId)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const payload = (await res.json().catch(() => ({}))) as Payload & { amount?: number };
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Could not drain funds.");
      pushToast("Funds drained", "The pool total was updated and the move was written to the audit log.", "success");
      closeDrain();
      await load();
      onChanged();
    } catch (error) {
      pushToast("Could not drain funds", error instanceof Error ? error.message : "Please try again.", "error");
    } finally {
      setDraining(false);
    }
  };

  const drainAllDeposits = async (reason: string) => {
    setDraining(true);
    try {
      const res = await fetch("/api/budget/deposits", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ periodId, reason }),
      });
      const payload = (await res.json().catch(() => ({}))) as Payload & { amount?: number; count?: number };
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Could not drain funds.");
      pushToast("All pool funds drained", "The pool total was updated and the move was written to the audit log.", "success");
      closeDrain();
      await load();
      onChanged();
    } catch (error) {
      pushToast("Could not drain funds", error instanceof Error ? error.message : "Please try again.", "error");
    } finally {
      setDraining(false);
    }
  };

  return (
    <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
      <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3 border-b border-[rgba(22,50,79,0.08)]">
        <div>
          <h2 className="text-[15px] font-semibold text-[#0D2135]">University pool</h2>
          <p className="text-[11px] text-[#7D8EA1]">
            {money(deposits.reduce((sum, d) => sum + Number(d.amount ?? 0), 0))} recorded across {deposits.length} fund source{deposits.length === 1 ? "" : "s"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {deposits.length > 0 && (
            <button
              type="button"
              onClick={openDrainAll}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-[#FBEAEA] text-[11px] font-semibold text-[#A64545] hover:bg-[#F5D9D9]"
            >
              <Trash2 className="w-3.5 h-3.5" /> Drain all
            </button>
          )}
          <button type="button" onClick={() => void load()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-white hairline-border text-[11px] font-semibold text-[#4A6580] hover:bg-[#F4F2EA]">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          <button type="button" onClick={() => setOpen((value) => !value)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-[#E7D3A1] text-[11px] font-semibold text-[#0D2135] hover:bg-[#DFC484]">
            {open ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            {open ? "Cancel" : "Add funds"}
          </button>
        </div>
      </div>

      {open && (
        <form onSubmit={add} className="px-5 py-4 bg-[#FAFAF7] border-b border-[rgba(22,50,79,0.08)] flex flex-col gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-[11px] font-semibold text-[#4A6580]">
              Amount added (₱)
              <input value={amount} onChange={(e) => setAmount(e.target.value)} type="number" min="0" step="0.01"
                className="mt-1 w-full px-2.5 py-1.5 rounded-[6px] hairline-border text-[12px] bg-white" />
            </label>
            <label className="block text-[11px] font-semibold text-[#4A6580]">
              Source / note
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="University fund, grant, donation..."
                className="mt-1 w-full px-2.5 py-1.5 rounded-[6px] hairline-border text-[12px] bg-white" />
            </label>
            <div>
              <p className="text-[11px] font-semibold text-[#4A6580]">Scope from (optional)</p>
              <DateSelects
                label="Scope from"
                value={fromDate}
                onChange={setFromDate}
                className="mt-1"
              />
            </div>
            <div>
              <p className="text-[11px] font-semibold text-[#4A6580]">Scope until (optional)</p>
              <DateSelects
                label="Scope until"
                value={toDate}
                onChange={setToDate}
                min={fromDate || undefined}
                className="mt-1"
              />
            </div>
          </div>
          <label className="block text-[11px] font-semibold text-[#4A6580]">
            Supporting document (optional, 25 MB max)
            <span className="mt-1 flex items-center gap-2">
              <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="text-[11px] text-[#4A6580]" />
              {file ? <span className="text-[10px] text-[#7D8EA1] truncate">{file.name}</span> : null}
            </span>
          </label>
          <div className="flex justify-end">
            <button type="submit" disabled={busy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[8px] bg-[#E7D3A1] text-[11px] font-semibold text-[#0D2135] hover:bg-[#DFC484] disabled:opacity-50">
              {busy ? "Saving…" : "Add to pool"}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="px-5 py-8 text-center text-[12px] text-[#7D8EA1]">Loading fund sources…</p>
      ) : deposits.length === 0 ? (
        <div className="px-5 py-8 text-center">
          <Wallet className="w-7 h-7 mx-auto text-[#C9A24B]" />
          <p className="mt-2 text-[12px] text-[#7D8EA1]">No funds recorded yet. Add the first source to unlock allocations.</p>
        </div>
      ) : (
        <ul className="divide-y divide-[rgba(22,50,79,0.06)]">
          {deposits.map((deposit) => (
            <li key={deposit.id} className="px-5 py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-[12px] font-semibold text-[#0D2135]">{money(deposit.amount)} · {deposit.note || "Fund source"}</p>
                  <p className="text-[10px] text-[#7D8EA1]">
                    {when(deposit.recordedAt)} · {deposit.spendFrom || deposit.spendTo
                      ? `${when(deposit.spendFrom)} – ${when(deposit.spendTo)}`
                      : "whole period"}
                    {deposit.recordedBy ? ` · ${deposit.recordedBy}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openDrain(deposit)}
                  className="inline-flex items-center gap-1 rounded-[8px] px-2 py-1 text-[10px] font-semibold text-[#A64545] hover:bg-[#FBEAEA]"
                  title="Drain / remove this fund source"
                >
                  <Trash2 className="w-3 h-3" /> Drain
                </button>
              </div>
              {deposit.files && deposit.files.length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-2">
                  {deposit.files.map((doc) => (
                    <li key={doc.id} className="inline-flex items-center gap-1.5 rounded-full bg-[#F4F2EA] px-2 py-1">
                      <FileText className="w-3 h-3 text-[#A8822F]" />
                      <a href={`/api/documents/preview?id=${encodeURIComponent(doc.storagePath)}`} target="_blank" rel="noreferrer"
                        className="text-[10px] font-semibold text-[#16324F] hover:underline max-w-[220px] truncate">
                        {doc.name}
                      </a>
                      <button type="button" onClick={() => setPendingFile({ depositId: deposit.id, file: doc })}
                        className="text-[#A64545] hover:bg-[#FBEAEA] rounded-full p-0.5" title="Remove document">
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={Boolean(pendingFile)}
        title="Remove this supporting document?"
        message={pendingFile ? `“${pendingFile.file.name}” will be removed from this fund source.` : ""}
        confirmLabel="Remove document"
        destructive
        onCancel={() => setPendingFile(null)}
        onConfirm={async () => {
          if (!pendingFile) return;
          const target = pendingFile;
          setPendingFile(null);
          await removeFile(target.depositId, target.file.id);
        }}
      />
      {(pendingDrain || drainAll) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="drain-dialog-title"
        >
          <div className="fixed inset-0 bg-[#0D2135]/40" onClick={closeDrain} />
          <div className="relative z-10 w-full max-w-md bg-white rounded-[16px] hairline-border p-6">
            <h3 id="drain-dialog-title" className="font-serif-title text-[20px] font-semibold text-[#0D2135]">
              {drainAll ? "Drain all pool funds?" : "Drain this fund source?"}
            </h3>
            <p className="text-[13px] text-[#4A6580] mt-2 leading-relaxed">
              {drainAll
                ? `${money(drainTotal)} across ${deposits.length} fund source${deposits.length === 1 ? "" : "s"} will be removed from the university pool. This move is written to the audit log.`
                : `${money(pendingDrain?.amount ?? 0)} will be removed from the university pool. This move is written to the audit log.`}
            </p>
            <label className="block mt-4 text-[11px] font-semibold text-[#4A6580]">
              Type <span className="font-mono text-[#A64545]">drain funds</span> to confirm
              <input
                value={drainPhrase}
                onChange={(event) => setDrainPhrase(event.target.value)}
                placeholder="drain funds"
                autoComplete="off"
                className="mt-1 w-full px-2.5 py-1.5 rounded-[6px] hairline-border text-[12px] bg-white"
              />
            </label>
            <label className="block mt-3 text-[11px] font-semibold text-[#4A6580]">
              Reason (required)
              <textarea
                value={drainReason}
                onChange={(event) => setDrainReason(event.target.value)}
                placeholder="Why is this fund source being drained?"
                rows={3}
                maxLength={500}
                className="mt-1 w-full px-2.5 py-1.5 rounded-[6px] hairline-border text-[12px] bg-white resize-y"
              />
            </label>
            <p className="mt-1 text-[10px] text-[#7D8EA1]">
              {reasonOk ? `${drainReason.trim().length}/500 characters` : "At least 5 characters."}
            </p>
            <div className="flex items-center justify-end gap-2 mt-5">
              <button
                type="button"
                onClick={closeDrain}
                disabled={draining}
                className="px-4 py-2 rounded-[8px] bg-[#F4F2EA] text-[#16324F] text-[12px] font-medium hover:bg-[#EAE7DC] disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!canDrain}
                onClick={() => {
                  if (!canDrain) return;
                  if (drainAll) void drainAllDeposits(drainReason.trim());
                  else if (pendingDrain) void drainDeposit(pendingDrain.id, drainReason.trim());
                }}
                className="px-4 py-2 rounded-[8px] text-[12px] font-semibold text-white bg-[#A64545] hover:bg-[#8E3939] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {draining ? "Draining…" : drainAll ? "Drain all funds" : "Drain funds"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
