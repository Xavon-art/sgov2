import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Check, FileText, Paperclip, Plus, RefreshCw, Send, Trash2, X } from "lucide-react";
import { uploadDocument } from "../../upload";
import { DateSelects } from "../ui/DateSelects";
import { ConfirmDialog } from "../ui/ConfirmDialog";

type UnitOption = { unitId: string; unitName?: string; unitType?: string; campusName?: string };

type LiqFile = {
  id: string;
  storagePath: string;
  name: string;
  mimeType?: string;
  sizeBytes?: number;
  createdAt?: string;
};

type Liquidation = {
  id: string;
  unitId: string;
  unitName?: string;
  unitType?: string;
  campusName?: string;
  periodLabel?: string;
  title: string;
  note?: string;
  amount: number;
  status: string;
  decisionRemark?: string;
  dueOn?: string | null;
  autoApproved?: boolean;
  isOwn?: boolean;
  createdAt?: string;
  submittedAt?: string | null;
  decidedAt?: string | null;
  files: LiqFile[];
};

type Payload = { ok?: boolean; liquidations?: Liquidation[]; isUsg?: boolean; message?: string };

const MAX_BYTES = 26214400;

const money = (n: number | null | undefined) =>
  `₱${Number(n ?? 0).toLocaleString("en-PH", { maximumFractionDigits: 2 })}`;

const when = (v?: string | null) => {
  if (!v) return "—";
  const d = new Date(v);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
};

const statusTone = (status: string) => {
  if (status === "approved") return "bg-[#EAF2EC] text-[#4F7A5A]";
  if (status === "under_review") return "bg-[#F7EFD8] text-[#A8822F]";
  if (status === "returned") return "bg-[#F7EFD8] text-[#7A5B15]";
  if (status === "rejected") return "bg-[#FBEAEA] text-[#A64545]";
  return "bg-[#F4F2EA] text-[#7D8EA1]";
};

const statusText = (status: string, autoApproved?: boolean) =>
  status === "under_review"
    ? "Under review"
    : status === "approved" && autoApproved
      ? "Approved (self)"
      : status.charAt(0).toUpperCase() + status.slice(1);

export const LiquidationPanel: React.FC<{
  isUsg: boolean;
  periodId: string;
  units: UnitOption[];
  pushToast: (title: string, body?: string, tone?: "success" | "error" | "warning") => void;
  onChanged: () => void;
  selfUnitName?: string;
}> = ({ isUsg, periodId, units, pushToast, onChanged, selfUnitName }) => {
  const [rows, setRows] = useState<Liquidation[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState("");
  const [formMode, setFormMode] = useState<"request" | "self" | null>(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState("");
  const [unitId, setUnitId] = useState("");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [amount, setAmount] = useState("");
  const [dueOn, setDueOn] = useState("");
  const [remark, setRemark] = useState("");
  const [pendingFile, setPendingFile] = useState<{ row: Liquidation; file: LiqFile } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/budget/liquidations?periodId=${encodeURIComponent(periodId)}`, {
        cache: "no-store",
      });
      const payload = (await res.json().catch(() => ({}))) as Payload;
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Unable to load liquidations.");
      setRows(payload.liquidations ?? []);
    } catch (error) {
      pushToast("Could not load liquidations", error instanceof Error ? error.message : "Please try again.", "error");
    } finally {
      setLoading(false);
    }
  }, [periodId, pushToast]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!selectedId && rows.length > 0) setSelectedId(rows[0].id);
  }, [rows, selectedId]);

  const openForm = (mode: "request" | "self") => {
    setFormMode((current) => (current === mode ? null : mode));
    setUnitId(""); setTitle(""); setNote(""); setAmount(""); setDueOn("");
  };

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!formMode) return;
    if ((formMode === "request" && !unitId) || title.trim().length < 4) {
      pushToast(
        "Complete the liquidation",
        formMode === "request" ? "Pick a council and give the report a title." : "Give the liquidation a title.",
        "warning",
      );
      return;
    }
    setSaving(true);
    try {
      const self = formMode === "self";
      const res = await fetch("/api/budget/liquidations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          periodId,
          self,
          unitId: self ? undefined : unitId,
          title, note,
          amount: Number(amount || 0),
          dueOn: self ? null : dueOn || null,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as Payload & { status?: string };
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Could not create the liquidation.");
      pushToast(
        self ? "Liquidation created" : "Liquidation requested",
        self
          ? "Attach your supporting files, then submit. USG filings approve on submit."
          : "The council can now upload supporting files.",
        "success",
      );
      setUnitId(""); setTitle(""); setNote(""); setAmount(""); setDueOn("");
      setFormMode(null);
      await load();
      onChanged();
    } catch (error) {
      pushToast("Could not create liquidation", error instanceof Error ? error.message : "Please try again.", "error");
    } finally {
      setSaving(false);
    }
  };

  const attach = async (row: Liquidation, file: File) => {
    if (file.size > MAX_BYTES) {
      pushToast("File too large", "Each supporting file must be 25 MB or less.", "error");
      return;
    }
    setBusy(row.id);
    try {
      const doc = await uploadDocument(file, row.id, "liquidation");
      const res = await fetch(`/api/budget/liquidations/${encodeURIComponent(row.id)}/files`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storagePath: doc.storagePath,
          originalName: doc.name,
          mimeType: doc.mime,
          sizeBytes: doc.size,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as Payload;
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Could not attach the file.");
      pushToast("File attached", `${doc.name} is ready for the liquidation.`, "success");
      await load();
    } catch (error) {
      pushToast("Could not attach file", error instanceof Error ? error.message : "Please try again.", "error");
    } finally {
      setBusy("");
    }
  };

  const removeFile = async (row: Liquidation, file: LiqFile) => {
    setBusy(row.id);
    try {
      const res = await fetch(
        `/api/budget/liquidations/${encodeURIComponent(row.id)}/files?fileId=${encodeURIComponent(file.id)}`,
        { method: "DELETE" },
      );
      const payload = (await res.json().catch(() => ({}))) as Payload;
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Could not remove the file.");
      await load();
    } catch (error) {
      pushToast("Could not remove file", error instanceof Error ? error.message : "Please try again.", "error");
    } finally {
      setBusy("");
    }
  };

  const submit = async (row: Liquidation) => {
    setBusy(row.id);
    try {
      const res = await fetch(`/api/budget/liquidations/${encodeURIComponent(row.id)}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: row.note ?? "" }),
      });
      const payload = (await res.json().catch(() => ({}))) as Payload & { autoApproved?: boolean };
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Could not submit the liquidation.");
      if (payload.autoApproved) {
        pushToast("Liquidation approved", "Your filing is auto-approved and visible to all councils.", "success");
      } else {
        pushToast("Liquidation submitted", "USG will review the supporting files.", "success");
      }
      await load();
      onChanged();
    } catch (error) {
      pushToast("Could not submit", error instanceof Error ? error.message : "Please try again.", "error");
    } finally {
      setBusy("");
    }
  };

  const decide = async (row: Liquidation, decision: "approved" | "returned" | "rejected") => {
    const note = remark.trim();
    if (decision !== "approved" && note.length < 2) {
      pushToast("Remark required", "Tell the council why it was returned or rejected.", "warning");
      return;
    }
    setBusy(row.id);
    try {
      const res = await fetch(`/api/budget/liquidations/${encodeURIComponent(row.id)}/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, remark: note }),
      });
      const payload = (await res.json().catch(() => ({}))) as Payload;
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Could not save the decision.");
      pushToast("Decision saved", `Liquidation marked ${decision}.`, "success");
      setRemark("");
      await load();
      onChanged();
    } catch (error) {
      pushToast("Could not save decision", error instanceof Error ? error.message : "Please try again.", "error");
    } finally {
      setBusy("");
    }
  };

  const selected = useMemo(
    () => rows.find((row) => row.id === selectedId) ?? rows[0] ?? null,
    [rows, selectedId],
  );
  const pendingCount = rows.filter((row) => row.status === "under_review" || row.status === "requested").length;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold text-[#0D2135]">Liquidation reports</h2>
          <p className="text-[11px] text-[#7D8EA1]">
            {isUsg
              ? "Request a report from a council, file your own, and review what councils submit."
              : "File your own liquidation, upload supporting files, and follow USG's decision."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => void load()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-white hairline-border text-[11px] font-semibold text-[#4A6580] hover:bg-[#F4F2EA]">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          {isUsg && (
            <button type="button" onClick={() => openForm("request")}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-white hairline-border text-[11px] font-semibold text-[#16324F] hover:bg-[#F4F2EA]">
              {formMode === "request" ? <X className="w-3.5 h-3.5" /> : <FileText className="w-3.5 h-3.5" />}
              {formMode === "request" ? "Cancel" : "Request report"}
            </button>
          )}
          <button type="button" onClick={() => openForm("self")}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-[#E7D3A1] text-[11px] font-semibold text-[#0D2135] hover:bg-[#DFC484]">
            {formMode === "self" ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            {formMode === "self" ? "Cancel" : isUsg ? "File my liquidation" : "File liquidation"}
          </button>
        </div>
      </div>

      {formMode && (
        <form onSubmit={create} className="bg-white rounded-[16px] hairline-border p-5 flex flex-col gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {formMode === "request" ? (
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
            ) : (
              <div className="block text-[11px] font-semibold text-[#4A6580]">
                Filing for
                <p className="mt-1 px-2.5 py-1.5 rounded-[6px] bg-[#FAFAF7] hairline-border text-[12px] font-normal text-[#0D2135] truncate">
                  {selfUnitName ?? (isUsg ? "USG office" : "Your council")}
                </p>
              </div>
            )}
            <label className="block text-[11px] font-semibold text-[#4A6580]">
              Expected amount (₱)
              <input value={amount} onChange={(e) => setAmount(e.target.value)} type="number" min="0" step="0.01"
                className="mt-1 w-full px-2.5 py-1.5 rounded-[6px] hairline-border text-[12px] bg-white" />
            </label>
            {formMode === "request" ? (
              <div>
                <p className="text-[11px] font-semibold text-[#4A6580]">Due on (optional)</p>
                <DateSelects label="Liquidation due date" value={dueOn} onChange={setDueOn} className="mt-1" />
              </div>
            ) : (
              <div className="block text-[11px] font-semibold text-[#4A6580]">
                Files
                <p className="mt-1 px-2.5 py-1.5 rounded-[6px] bg-[#FAFAF7] hairline-border text-[12px] font-normal text-[#4A6580]">
                  Create the report, then attach supporting files below.
                </p>
              </div>
            )}
            <label className="block text-[11px] font-semibold text-[#4A6580]">
              Title
              <input value={title} onChange={(e) => setTitle(e.target.value)}
                placeholder="November 2026 liquidation"
                className="mt-1 w-full px-2.5 py-1.5 rounded-[6px] hairline-border text-[12px] bg-white" />
            </label>
          </div>
          <label className="block text-[11px] font-semibold text-[#4A6580]">
            Instructions to the council (optional)
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2}
              className="mt-1 w-full px-2.5 py-1.5 rounded-[6px] hairline-border text-[12px] bg-white" />
          </label>
          <div className="flex justify-end">
            <button type="submit" disabled={saving}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[8px] bg-[#E7D3A1] text-[11px] font-semibold text-[#0D2135] hover:bg-[#DFC484] disabled:opacity-50">
              {saving ? "Saving…" : "Send request"}
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <section className="lg:col-span-2 bg-white rounded-[16px] hairline-border overflow-hidden">
          <div className="px-5 py-4 border-b border-[rgba(22,50,79,0.08)]">
            <h3 className="text-[13px] font-semibold text-[#0D2135]">Liquidation reports</h3>
            <p className="text-[11px] text-[#7D8EA1]">
              {pendingCount === 0 ? "Nothing pending." : `${pendingCount} need attention.`}
            </p>
          </div>
          {loading ? (
            <p className="px-5 py-8 text-center text-[12px] text-[#7D8EA1]">Loading…</p>
          ) : rows.length === 0 ? (
            <p className="px-5 py-8 text-center text-[12px] text-[#7D8EA1]">No liquidations yet.</p>
          ) : (
            <ul className="divide-y divide-[rgba(22,50,79,0.06)] max-h-[520px] overflow-y-auto">
              {rows.map((row) => (
                <li key={row.id}>
                  <button type="button" onClick={() => { setSelectedId(row.id); setRemark(""); }}
                    className={`w-full text-left px-4 py-3 transition-colors ${
                      selected?.id === row.id ? "bg-[#F7EFD8]" : "hover:bg-[#FAFAF7]"
                    }`}>
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[12px] font-semibold text-[#0D2135] leading-snug">{row.title}</p>
                      <span className={`shrink-0 px-1.5 py-0.5 rounded-full text-[9px] font-semibold ${statusTone(row.status)}`}>
                        {statusText(row.status, row.autoApproved)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[#7D8EA1]">
                      {row.unitName ?? "Council"} · {money(row.amount)}
                    </p>
                    <p className="text-[10px] text-[#7D8EA1]">
                      {row.files.length} file{row.files.length === 1 ? "" : "s"} · {when(row.createdAt)}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="lg:col-span-3 bg-white rounded-[16px] hairline-border p-5">
          {!selected ? (
            <div className="flex h-full flex-col items-center justify-center py-10 text-center">
              <FileText className="w-8 h-8 text-[#CED6E0]" />
              <p className="mt-3 text-[13px] font-semibold text-[#0D2135]">Choose a liquidation</p>
              <p className="mt-1 text-[11px] text-[#7D8EA1]">Pick a report to see its files and decision.</p>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-[15px] font-semibold text-[#0D2135]">{selected.title}</h3>
                  <p className="text-[11px] text-[#7D8EA1]">
                    {selected.unitName ?? "Council"}
                    {selected.campusName ? ` · ${selected.campusName}` : ""} · {money(selected.amount)}
                  </p>
                  <p className="text-[11px] text-[#7D8EA1]">
                    Requested {when(selected.createdAt)}
                    {selected.dueOn ? ` · due ${when(selected.dueOn)}` : ""}
                  </p>
                </div>
                <span className={`shrink-0 px-2 py-1 rounded-full text-[10px] font-semibold ${statusTone(selected.status)}`}>
                  {statusText(selected.status, selected.autoApproved)}
                </span>
              </div>

              {selected.note && (
                <p className="rounded-[8px] bg-[#FAFAF7] hairline-border px-3 py-2 text-[11px] text-[#4A6580]">
                  {selected.note}
                </p>
              )}
              {selected.decisionRemark && (
                <p className="rounded-[8px] bg-[#F7EFD8] px-3 py-2 text-[11px] text-[#7A5B15]">
                  <span className="font-semibold">USG remark: </span>{selected.decisionRemark}
                </p>
              )}

              <div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold text-[#4A6580]">Supporting files</p>
                  {selected.status !== "approved" && selected.status !== "rejected" && (
                    <label className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] bg-white hairline-border text-[11px] font-semibold text-[#16324F] cursor-pointer ${busy === selected.id ? "opacity-60" : ""}`}>
                      <Paperclip className="w-3 h-3" /> Attach file
                      <input type="file" className="hidden" disabled={busy === selected.id}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (file) void attach(selected, file);
                        }} />
                    </label>
                  )}
                </div>
                <p className="mt-1 text-[10px] text-[#7D8EA1]">Any format · 25 MB max per file.</p>
                {selected.files.length === 0 ? (
                  <p className="mt-3 text-[11px] text-[#7D8EA1]">No files attached yet.</p>
                ) : (
                  <ul className="mt-2 divide-y divide-[rgba(22,50,79,0.06)]">
                    {selected.files.map((file) => (
                      <li key={file.id} className="py-2 flex items-center justify-between gap-2">
                        <a href={`/api/documents/preview?id=${encodeURIComponent(file.storagePath)}`}
                          target="_blank" rel="noreferrer"
                          className="min-w-0 text-[11px] font-semibold text-[#16324F] hover:underline truncate">
                          {file.name}
                        </a>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[10px] text-[#7D8EA1]">
                            {Math.max(1, Math.round((file.sizeBytes ?? 0) / 1024))} KB
                          </span>
                          {selected.status !== "approved" && selected.status !== "rejected" && (
                            <button type="button" onClick={() => setPendingFile({ row: selected, file })}
                              className="p-1 text-[#A64545] hover:bg-[#FBEAEA] rounded-[6px]" title="Remove file">
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {isUsg && selected.status === "under_review" && (
                <label className="block text-[11px] font-semibold text-[#4A6580]">
                  Remark (required when returning or rejecting)
                  <textarea
                    value={remark}
                    onChange={(e) => setRemark(e.target.value)}
                    rows={2}
                    placeholder="What should the council fix or know?"
                    className="mt-1 w-full px-2.5 py-1.5 rounded-[6px] hairline-border text-[12px] bg-white font-normal"
                  />
                </label>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[rgba(22,50,79,0.08)] pt-3">
                {selected.isOwn && (selected.status === "requested" || selected.status === "returned") && (
                  <button type="button" onClick={() => void submit(selected)} disabled={busy === selected.id}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[8px] bg-[#E7D3A1] text-[11px] font-semibold text-[#0D2135] hover:bg-[#DFC484] disabled:opacity-50">
                    <Send className="w-3.5 h-3.5" />
                    {busy === selected.id ? "Submitting…" : isUsg ? "Submit & auto-approve" : "Submit for review"}
                  </button>
                )}
                {isUsg && !selected.isOwn && selected.status === "under_review" && (
                  <>
                    <button type="button" onClick={() => void decide(selected, "rejected")}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-[8px] bg-[#FBEAEA] text-[11px] font-semibold text-[#A64545] hover:bg-[#F7DADA]">
                      <X className="w-3.5 h-3.5" /> Reject
                    </button>
                    <button type="button" onClick={() => void decide(selected, "returned")}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-[8px] bg-white hairline-border text-[11px] font-semibold text-[#4A6580] hover:bg-[#F4F2EA]">
                      Return for changes
                    </button>
                    <button type="button" onClick={() => void decide(selected, "approved")}
                      className="inline-flex items-center gap-1 px-3.5 py-2 rounded-[8px] bg-[#E7D3A1] text-[11px] font-semibold text-[#0D2135] hover:bg-[#DFC484]">
                      <Check className="w-3.5 h-3.5" /> Approve
                    </button>
                  </>
                )}
                {selected.status === "approved" && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4F7A5A]">
                    <Check className="w-3.5 h-3.5" />
                    {selected.autoApproved ? "Approved — visible to all" : "Approved"}
                  </span>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(pendingFile)}
        title="Remove this liquidation file?"
        message={pendingFile ? `“${pendingFile.file.name}” will be removed from this liquidation.` : ""}
        confirmLabel="Remove file"
        destructive
        onCancel={() => setPendingFile(null)}
        onConfirm={async () => {
          if (!pendingFile) return;
          const target = pendingFile;
          setPendingFile(null);
          await removeFile(target.row, target.file);
        }}
      />
    </div>
  );
};
