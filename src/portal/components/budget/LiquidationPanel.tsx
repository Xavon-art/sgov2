import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileText,
  Paperclip,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { uploadDocument } from "../../upload";
import { DateSelects } from "../ui/DateSelects";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { ProgressSteps } from "../ui/ProgressSteps";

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

type WizardMode = "request" | "self";

type Wizard = {
  mode: WizardMode;
  step: number;
  unitId: string;
  title: string;
  note: string;
  amount: string;
  dueOn: string;
  files: File[];
  error: string | null;
};

type Sent = {
  id: string;
  mode: WizardMode;
  title: string;
  target: string;
  autoApproved: boolean;
  status: string;
};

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

const sizeLabel = (bytes?: number) => `${Math.max(1, Math.round((bytes ?? 0) / 1024))} KB`;

const statusTone = (status: string) => {
  if (status === "approved") return "bg-[#EAF2EC] text-[#4F7A5A]";
  if (status === "under_review") return "bg-[#F7EFD8] text-[#A8822F]";
  if (status === "returned") return "bg-[#F7EFD8] text-[#7A5B15]";
  if (status === "rejected") return "bg-[#FBEAEA] text-[#A64545]";
  return "bg-[#F4F2EA] text-[#7D8EA1]";
};

const statusText = (status: string, autoApproved?: boolean, isOwn?: boolean) => {
  if (status === "requested") return isOwn ? "Awaiting files" : "Sent";
  if (status === "under_review") return "Under review";
  if (status === "approved") return autoApproved ? "Approved (self)" : "Approved";
  if (status === "returned") return "Returned";
  return status.charAt(0).toUpperCase() + status.slice(1);
};

/** Four-point tracker shared by the list, the detail pane, and the sent receipt. */
const buildSteps = (row: Liquidation) => {
  const submitted =
    Boolean(row.submittedAt) ||
    ["under_review", "approved", "rejected", "returned"].includes(row.status);
  const decided =
    Boolean(row.decidedAt) ||
    ["approved", "rejected", "returned"].includes(row.status);
  const decisionLabel =
    row.status === "approved"
      ? row.autoApproved
        ? "Approved (self)"
        : "Approved"
      : row.status === "rejected"
        ? "Rejected"
        : row.status === "returned"
          ? "Returned"
          : "Decision";
  return [
    {
      label: row.isOwn ? "Filed" : "Requested",
      done: true,
      detail: when(row.createdAt),
    },
    {
      label: "Files attached",
      done: row.files.length > 0,
      detail:
        row.files.length > 0
          ? `${row.files.length} file${row.files.length === 1 ? "" : "s"}`
          : "Pending",
    },
    {
      label: "Submitted",
      done: submitted,
      detail: submitted ? when(row.submittedAt ?? row.createdAt) : "Pending",
    },
    {
      label: decisionLabel,
      done: decided,
      detail: decided ? when(row.decidedAt) : "Pending",
    },
  ];
};

const Timeline: React.FC<{ row: Liquidation }> = ({ row }) => {
  const steps = buildSteps(row);
  return (
    <ol className="grid grid-cols-2 sm:grid-cols-4 gap-2">
      {steps.map((step, index) => (
        <li
          key={step.label}
          className={`rounded-[8px] border px-2.5 py-2 ${
            step.done
              ? "border-[#4F7A5A]/25 bg-[#EAF2EC]/50"
              : "border-[rgba(22,50,79,0.10)] bg-[#FAFAF7]"
          }`}
        >
          <div className="flex items-center gap-1.5">
            <span
              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-semibold ${
                step.done ? "bg-[#4F7A5A] text-white" : "bg-[#E7E3D8] text-[#7D8EA1]"
              }`}
            >
              {step.done ? <Check className="h-2.5 w-2.5" /> : index + 1}
            </span>
            <p className="truncate text-[10px] font-semibold text-[#0D2135]">{step.label}</p>
          </div>
          <p className="mt-0.5 truncate text-[9px] text-[#7D8EA1]">{step.detail}</p>
        </li>
      ))}
    </ol>
  );
};

export const LiquidationPanel: React.FC<{
  isUsg: boolean;
  periodId: string;
  units: UnitOption[];
  pushToast: (title: string, body?: string, tone?: "success" | "error" | "warning") => void;
  onChanged: () => void;
  selfUnitName?: string;
  refreshKey?: number;
}> = ({ isUsg, periodId, units, pushToast, onChanged, selfUnitName, refreshKey }) => {
  const [rows, setRows] = useState<Liquidation[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState("");
  const [wizard, setWizard] = useState<Wizard | null>(null);
  const [sent, setSent] = useState<Sent | null>(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState("");
  const [remark, setRemark] = useState("");
  const [pendingFile, setPendingFile] = useState<{ row: Liquidation; file: LiqFile } | null>(null);
  const skipFirstRefresh = useRef(true);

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

  // Realtime signals from the portal bump `refreshKey`, so both USG and LSG see
  // requests, uploads and decisions without a manual refresh.
  useEffect(() => {
    if (skipFirstRefresh.current) {
      skipFirstRefresh.current = false;
      return;
    }
    void load();
  }, [refreshKey, load]);

  useEffect(() => {
    if (!selectedId && rows.length > 0) setSelectedId(rows[0].id);
  }, [rows, selectedId]);

  const openWizard = (mode: WizardMode) => {
    setSent(null);
    setWizard((current) =>
      current?.mode === mode
        ? null
        : { mode, step: 1, unitId: "", title: "", note: "", amount: "", dueOn: "", files: [], error: null },
    );
  };

  const patchWizard = (patch: Partial<Wizard>) =>
    setWizard((current) => (current ? { ...current, ...patch, error: null } : current));

  const addWizardFiles = async (list: FileList | null) => {
    if (!list || !wizard) return;
    const copies: File[] = [];
    for (const file of Array.from(list)) {
      if (file.size > MAX_BYTES) {
        pushToast("File too large", `${file.name} is over the 25 MB limit.`, "error");
        continue;
      }
      // Snapshot the bytes now: resetting the input below would otherwise
      // invalidate the browser File and stall the upload later.
      const buffer = await file.arrayBuffer();
      copies.push(new File([buffer], file.name, { type: file.type, lastModified: file.lastModified }));
    }
    if (copies.length > 0) {
      setWizard((current) =>
        current ? { ...current, files: [...current.files, ...copies], error: null } : current,
      );
    }
  };

  const goToStep = (next: number) => {
    if (!wizard) return;
    if (next > 1) {
      if (wizard.title.trim().length < 4) {
        patchWizard({ step: 1, error: "Give the liquidation a clear title (at least 4 characters)." });
        return;
      }
      if (wizard.mode === "request" && !wizard.unitId) {
        patchWizard({ step: 1, error: "Pick the council that should file the report." });
        return;
      }
    }
    if (next > 2 && wizard.mode === "self" && wizard.files.length === 0) {
      patchWizard({ step: 2, error: "Attach at least one supporting file before continuing." });
      return;
    }
    setWizard({ ...wizard, step: next, error: null });
  };

  const finishWizard = async () => {
    if (!wizard) return;
    const targetUnit = units.find((unit) => unit.unitId === wizard.unitId);
    const target =
      wizard.mode === "request"
        ? targetUnit?.unitName ?? targetUnit?.campusName ?? "the council"
        : selfUnitName ?? (isUsg ? "USG office" : "Your council");
    setSaving(true);
    try {
      const createRes = await fetch("/api/budget/liquidations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          periodId,
          self: wizard.mode === "self",
          unitId: wizard.mode === "self" ? undefined : wizard.unitId,
          title: wizard.title.trim(),
          note: wizard.note,
          amount: Number(wizard.amount || 0),
          dueOn: wizard.mode === "self" ? null : wizard.dueOn || null,
        }),
      });
      const created = (await createRes.json().catch(() => ({}))) as Payload & {
        id?: string;
        status?: string;
      };
      if (!createRes.ok || !created.ok || !created.id) {
        throw new Error(created.message ?? "Could not create the liquidation.");
      }

      for (const file of wizard.files) {
        const doc = await uploadDocument(file, created.id, "liquidation");
        const fileRes = await fetch(`/api/budget/liquidations/${encodeURIComponent(created.id)}/files`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            storagePath: doc.storagePath,
            originalName: doc.name,
            mimeType: doc.mime,
            sizeBytes: doc.size,
          }),
        });
        const filePayload = (await fileRes.json().catch(() => ({}))) as Payload;
        if (!fileRes.ok || !filePayload.ok) {
          throw new Error(filePayload.message ?? `Could not attach ${file.name}.`);
        }
      }

      let status = created.status ?? "requested";
      let autoApproved = false;
      if (wizard.mode === "self") {
        const submitRes = await fetch(`/api/budget/liquidations/${encodeURIComponent(created.id)}/submit`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ note: wizard.note }),
        });
        const submitted = (await submitRes.json().catch(() => ({}))) as Payload & {
          autoApproved?: boolean;
          status?: string;
        };
        if (!submitRes.ok || !submitted.ok) {
          throw new Error(submitted.message ?? "The report was saved but could not be submitted.");
        }
        autoApproved = submitted.autoApproved === true;
        status = submitted.status ?? (autoApproved ? "approved" : "under_review");
        pushToast(
          autoApproved ? "Liquidation approved" : "Liquidation submitted",
          autoApproved
            ? "Your filing is auto-approved and visible to all councils."
            : "USG will review your supporting files.",
          "success",
        );
      } else {
        pushToast(
          "Request sent",
          `${target} can now upload and submit the liquidation report.`,
          "success",
        );
      }

      setSelectedId(created.id);
      setWizard(null);
      setSent({
        id: created.id,
        mode: wizard.mode,
        title: wizard.title.trim(),
        target,
        autoApproved,
        status,
      });
      await load();
      onChanged();
    } catch (error) {
      setWizard((current) =>
        current
          ? { ...current, error: error instanceof Error ? error.message : "Please try again." }
          : current,
      );
      pushToast(
        wizard.mode === "self" ? "Could not file liquidation" : "Could not send request",
        error instanceof Error ? error.message : "Please try again.",
        "error",
      );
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
    if (row.files.length === 0) {
      pushToast("Attach supporting files", "A liquidation needs at least one file before it can be submitted.", "warning");
      return;
    }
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

  const pendingCount = rows.filter((row) =>
    isUsg ? row.status === "under_review" : row.status === "requested" || row.status === "returned",
  ).length;

  const wizardSteps =
    wizard?.mode === "request"
      ? ["Details", "Instructions & files", "Review & send"]
      : ["Details", "Supporting files", "Review & submit"];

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
          <button
            type="button"
            onClick={() => void load()}
            title="Refresh reports"
            aria-label="Refresh reports"
            className="inline-flex items-center justify-center w-8 h-8 rounded-[8px] bg-white hairline-border text-[#4A6580] hover:bg-[#F4F2EA]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          {isUsg && (
            <button
              type="button"
              onClick={() => openWizard("request")}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-white hairline-border text-[11px] font-semibold text-[#16324F] hover:bg-[#F4F2EA]"
            >
              {wizard?.mode === "request" ? <X className="w-3.5 h-3.5" /> : <FileText className="w-3.5 h-3.5" />}
              {wizard?.mode === "request" ? "Close" : "Request report"}
            </button>
          )}
          <button
            type="button"
            onClick={() => openWizard("self")}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-[#E7D3A1] text-[11px] font-semibold text-[#0D2135] hover:bg-[#DFC484]"
          >
            {wizard?.mode === "self" ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            {wizard?.mode === "self" ? "Close" : isUsg ? "File my liquidation" : "File liquidation"}
          </button>
        </div>
      </div>

      {sent && (
        <section className="rounded-[16px] border border-[#4F7A5A]/30 bg-[#EAF2EC] p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 shrink-0 text-[#4F7A5A]" />
              <div>
                <p className="text-[13px] font-semibold text-[#0D2135]">
                  {sent.mode === "request" ? "Request sent" : sent.autoApproved ? "Liquidation approved" : "Liquidation submitted"}
                </p>
                <p className="text-[11px] text-[#4A6580]">
                  {sent.title} · {sent.mode === "request" ? `sent to ${sent.target}` : `filed under ${sent.target}`}
                </p>
                <p className="mt-1 text-[11px] text-[#4A6580]">
                  {sent.mode === "request"
                    ? "Track it here: files → submitted → decision. This updates live on both sides."
                    : sent.autoApproved
                      ? "Visible to every council in the Spend tab right away."
                      : "USG sees it in their queue right away."}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (sent) setSelectedId(sent.id);
                  setSent(null);
                }}
                className="px-3 py-1.5 rounded-[8px] bg-white hairline-border text-[11px] font-semibold text-[#16324F] hover:bg-[#FAFAF7]"
              >
                View report
              </button>
              <button
                type="button"
                onClick={() => setSent(null)}
                className="px-3 py-1.5 rounded-[8px] bg-[#0D2135] text-[11px] font-semibold text-white hover:bg-[#16324F]"
              >
                Done
              </button>
            </div>
          </div>
        </section>
      )}

      {wizard && (
        <section className="flex flex-col gap-4">
          <ProgressSteps
            steps={wizardSteps}
            currentStep={wizard.step}
            onSelectStep={(step) => goToStep(step)}
          />

          {wizard.error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[10px] border border-[#A64545]/25 bg-[#FBEAEA] px-3.5 py-2.5 text-[11px] font-medium text-[#A64545]"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{wizard.error}</span>
            </div>
          )}

          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (wizard.step < 3) goToStep(wizard.step + 1);
              else void finishWizard();
            }}
            className="rounded-[16px] bg-white hairline-border p-5"
          >
            {wizard.step === 1 && (
              <div className="flex flex-col gap-4">
                <div>
                  <h3 className="text-[14px] font-semibold text-[#0D2135]">Step 1: Report details</h3>
                  <p className="text-[11px] text-[#7D8EA1]">
                    {wizard.mode === "request"
                      ? "Tell the council what to liquidate and when you need it."
                      : "Describe the spending this report covers."}
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {wizard.mode === "request" ? (
                    <label className="block text-[11px] font-semibold text-[#4A6580]">
                      Council
                      <select
                        value={wizard.unitId}
                        onChange={(event) => patchWizard({ unitId: event.target.value })}
                        className="mt-1 w-full rounded-[6px] hairline-border bg-white px-2.5 py-1.5 text-[12px] font-normal"
                      >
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
                      <p className="mt-1 truncate rounded-[6px] bg-[#FAFAF7] hairline-border px-2.5 py-1.5 text-[12px] font-normal text-[#0D2135]">
                        {selfUnitName ?? (isUsg ? "USG office" : "Your council")}
                      </p>
                    </div>
                  )}
                  <label className="block text-[11px] font-semibold text-[#4A6580]">
                    Amount (₱)
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={wizard.amount}
                      onChange={(event) => patchWizard({ amount: event.target.value })}
                      className="mt-1 w-full rounded-[6px] hairline-border bg-white px-2.5 py-1.5 text-[12px] font-normal"
                    />
                  </label>
                  <label className="block text-[11px] font-semibold text-[#4A6580] sm:col-span-2">
                    Title
                    <input
                      value={wizard.title}
                      onChange={(event) => patchWizard({ title: event.target.value })}
                      placeholder="November 2026 liquidation"
                      className="mt-1 w-full rounded-[6px] hairline-border bg-white px-2.5 py-1.5 text-[12px] font-normal"
                    />
                  </label>
                  {wizard.mode === "request" && (
                    <div className="sm:col-span-2">
                      <p className="text-[11px] font-semibold text-[#4A6580]">Due on (optional)</p>
                      <DateSelects
                        label="Liquidation due date"
                        value={wizard.dueOn}
                        onChange={(value) => patchWizard({ dueOn: value })}
                        className="mt-1"
                      />
                    </div>
                  )}
                </div>
              </div>
            )}

            {wizard.step === 2 && (
              <div className="flex flex-col gap-4">
                <div>
                  <h3 className="text-[14px] font-semibold text-[#0D2135]">
                    Step 2: {wizard.mode === "request" ? "Instructions & reference files" : "Supporting files"}
                  </h3>
                  <p className="text-[11px] text-[#7D8EA1]">
                    {wizard.mode === "request"
                      ? "Optional: attach reference files or leave the upload to the council."
                      : "Attach receipts, ORs, or photos. At least one file is required."}
                  </p>
                </div>
                <label className="block text-[11px] font-semibold text-[#4A6580]">
                  {wizard.mode === "request" ? "Instructions to the council (optional)" : "Notes (optional)"}
                  <textarea
                    value={wizard.note}
                    onChange={(event) => patchWizard({ note: event.target.value })}
                    rows={2}
                    className="mt-1 w-full rounded-[6px] hairline-border bg-white px-2.5 py-1.5 text-[12px] font-normal"
                  />
                </label>
                <div>
                  <label
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-white px-3 py-2 hairline-border text-[11px] font-semibold text-[#16324F] hover:bg-[#F4F2EA] ${
                      busy ? "opacity-60" : ""
                    }`}
                  >
                    <Upload className="h-3.5 w-3.5" /> Add files
                    <input
                      type="file"
                      multiple
                      className="hidden"
                      onChange={async (event) => {
                        const input = event.currentTarget;
                        await addWizardFiles(input.files);
                        input.value = "";
                      }}
                    />
                  </label>
                  <p className="mt-1 text-[10px] text-[#7D8EA1]">Any format · 25 MB max per file.</p>
                  {wizard.files.length === 0 ? (
                    <p className="mt-3 rounded-[8px] bg-[#FAFAF7] hairline-border px-3 py-2.5 text-[11px] text-[#7D8EA1]">
                      {wizard.mode === "request"
                        ? "No files yet. The council can upload them after receiving the request."
                        : "No files yet — add at least one to continue."}
                    </p>
                  ) : (
                    <ul className="mt-2 divide-y divide-[rgba(22,50,79,0.06)]">
                      {wizard.files.map((file, index) => (
                        <li key={`${file.name}-${index}`} className="flex items-center justify-between gap-2 py-2">
                          <span className="min-w-0 truncate text-[11px] font-semibold text-[#16324F]">{file.name}</span>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="text-[10px] text-[#7D8EA1]">{sizeLabel(file.size)}</span>
                            <button
                              type="button"
                              onClick={() =>
                                patchWizard({ files: wizard.files.filter((_, i) => i !== index) })
                              }
                              className="rounded-[6px] p-1 text-[#A64545] hover:bg-[#FBEAEA]"
                              title="Remove file"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {wizard.step === 3 && (
              <div className="flex flex-col gap-4">
                <div>
                  <h3 className="text-[14px] font-semibold text-[#0D2135]">
                    Step 3: {wizard.mode === "request" ? "Review & send" : "Review & submit"}
                  </h3>
                  <p className="text-[11px] text-[#7D8EA1]">
                    {wizard.mode === "request"
                      ? "The council sees this immediately and can start uploading files."
                      : isUsg
                        ? "Your own filing is auto-approved on submit and visible to councils."
                        : "Submitted reports go to USG for review."}
                  </p>
                </div>
                <dl className="grid grid-cols-1 gap-2 rounded-[12px] bg-[#FAFAF7] hairline-border p-3.5 text-[12px] sm:grid-cols-2">
                  <div>
                    <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1]">
                      {wizard.mode === "request" ? "Council" : "Filed under"}
                    </dt>
                    <dd className="mt-0.5 font-semibold text-[#0D2135]">
                      {wizard.mode === "request"
                        ? units.find((unit) => unit.unitId === wizard.unitId)?.unitName ??
                          units.find((unit) => unit.unitId === wizard.unitId)?.campusName ??
                          "—"
                        : selfUnitName ?? (isUsg ? "USG office" : "Your council")}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1]">Amount</dt>
                    <dd className="mt-0.5 font-semibold tabular-nums text-[#0D2135]">
                      {money(Number(wizard.amount || 0))}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1]">Title</dt>
                    <dd className="mt-0.5 font-semibold text-[#0D2135]">{wizard.title.trim() || "—"}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1]">
                      Files ({wizard.files.length})
                    </dt>
                    <dd className="mt-0.5 text-[#0D2135]">
                      {wizard.files.length === 0
                        ? "None — the council will upload them."
                        : wizard.files.map((file) => file.name).join(", ")}
                    </dd>
                  </div>
                  {wizard.note.trim() && (
                    <div className="sm:col-span-2">
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1]">
                        {wizard.mode === "request" ? "Instructions" : "Notes"}
                      </dt>
                      <dd className="mt-0.5 whitespace-pre-line text-[#4A6580]">{wizard.note.trim()}</dd>
                    </div>
                  )}
                </dl>
                <p className="text-[10px] text-[#7D8EA1]">
                  After sending, this report is tracked live: files attached → submitted → decision.
                </p>
              </div>
            )}

            <div className="mt-4 flex flex-col-reverse items-stretch gap-2 border-t border-[rgba(22,50,79,0.08)] pt-3 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                onClick={() => (wizard.step === 1 ? setWizard(null) : goToStep(wizard.step - 1))}
                className="inline-flex items-center justify-center gap-1.5 rounded-[8px] bg-white px-3 py-2 hairline-border text-[11px] font-semibold text-[#4A6580] hover:bg-[#F4F2EA]"
              >
                {wizard.step === 1 ? "Cancel" : <><ChevronLeft className="h-3.5 w-3.5" /> Back</>}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (wizard.step < 3) goToStep(wizard.step + 1);
                  else void finishWizard();
                }}
                disabled={saving}
                className="inline-flex items-center justify-center gap-1.5 rounded-[8px] bg-[#E7D3A1] px-4 py-2 text-[11px] font-semibold text-[#0D2135] hover:bg-[#DFC484] disabled:opacity-50"
              >
                {wizard.step < 3 ? (
                  <>Continue <ChevronRight className="h-3.5 w-3.5" /></>
                ) : saving ? (
                  "Sending…"
                ) : (
                  <>
                    <Send className="h-3.5 w-3.5" />
                    {wizard.mode === "request"
                      ? "Send request"
                      : isUsg
                        ? "File & auto-approve"
                        : "File & submit"}
                  </>
                )}
              </button>
            </div>
          </form>
        </section>
      )}

      {loading ? (
        <section className="rounded-[16px] bg-white p-8 text-center hairline-border">
          <p className="text-[12px] text-[#7D8EA1]">Loading liquidations…</p>
        </section>
      ) : rows.length === 0 ? (
        <section className="rounded-[16px] bg-white p-8 text-center hairline-border">
          <FileText className="mx-auto h-8 w-8 text-[#C9A24B]" />
          <h3 className="mt-3 text-[14px] font-semibold text-[#0D2135]">No liquidation reports yet</h3>
          <p className="mx-auto mt-1 max-w-[420px] text-[11px] text-[#7D8EA1]">
            {isUsg
              ? "Request a report from a council, or file the USG office's own liquidation."
              : "File your council's liquidation with receipts, then follow USG's decision here."}
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {isUsg && (
              <button
                type="button"
                onClick={() => openWizard("request")}
                className="inline-flex items-center gap-1.5 rounded-[8px] bg-white px-3 py-2 hairline-border text-[11px] font-semibold text-[#16324F] hover:bg-[#F4F2EA]"
              >
                <FileText className="h-3.5 w-3.5" /> Request report
              </button>
            )}
            <button
              type="button"
              onClick={() => openWizard("self")}
              className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#E7D3A1] px-3 py-2 text-[11px] font-semibold text-[#0D2135] hover:bg-[#DFC484]"
            >
              <Plus className="h-3.5 w-3.5" /> {isUsg ? "File my liquidation" : "File liquidation"}
            </button>
          </div>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
          <section className="overflow-hidden rounded-[16px] bg-white hairline-border lg:col-span-2">
            <div className="border-b border-[rgba(22,50,79,0.08)] px-5 py-4">
              <h3 className="text-[13px] font-semibold text-[#0D2135]">Reports</h3>
              <p className="text-[11px] text-[#7D8EA1]">
                {pendingCount === 0
                  ? `${rows.length} report${rows.length === 1 ? "" : "s"} · nothing pending.`
                  : `${pendingCount} need${pendingCount === 1 ? "s" : ""} attention · ${rows.length} total.`}
              </p>
            </div>
            <ul className="max-h-[520px] divide-y divide-[rgba(22,50,79,0.06)] overflow-y-auto">
              {rows.map((row) => (
                <li key={row.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(row.id);
                      setRemark("");
                    }}
                    className={`w-full px-4 py-3 text-left transition-colors ${
                      selected?.id === row.id ? "bg-[#F7EFD8]" : "hover:bg-[#FAFAF7]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[12px] font-semibold leading-snug text-[#0D2135]">{row.title}</p>
                      <span
                        className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${statusTone(
                          row.status,
                        )}`}
                      >
                        {statusText(row.status, row.autoApproved, row.isOwn)}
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
          </section>

          <section className="rounded-[16px] bg-white p-5 hairline-border lg:col-span-3">
            {!selected ? (
              <div className="flex h-full flex-col items-center justify-center py-10 text-center">
                <FileText className="h-8 w-8 text-[#CED6E0]" />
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
                      {selected.isOwn ? "Filed" : "Requested"} {when(selected.createdAt)}
                      {selected.dueOn ? ` · due ${when(selected.dueOn)}` : ""}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-semibold ${statusTone(selected.status)}`}
                  >
                    {statusText(selected.status, selected.autoApproved, selected.isOwn)}
                  </span>
                </div>

                <div>
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1]">Progress</p>
                  <Timeline row={selected} />
                </div>

                {!selected.isOwn && selected.status === "requested" && isUsg && (
                  <p className="rounded-[8px] bg-[#FAFAF7] px-3 py-2 text-[11px] text-[#4A6580] hairline-border">
                    Sent to {selected.unitName ?? "the council"} — waiting for them to upload files and submit.
                  </p>
                )}

                {selected.isOwn && selected.status === "requested" && (
                  <p className="rounded-[8px] bg-[#F7EFD8] px-3 py-2 text-[11px] text-[#7A5B15]">
                    USG requested this report. Attach your supporting files, then submit for review.
                  </p>
                )}

                {selected.note && (
                  <p className="rounded-[8px] bg-[#FAFAF7] px-3 py-2 text-[11px] text-[#4A6580] hairline-border">
                    {selected.note}
                  </p>
                )}
                {selected.decisionRemark && (
                  <p className="rounded-[8px] bg-[#F7EFD8] px-3 py-2 text-[11px] text-[#7A5B15]">
                    <span className="font-semibold">USG remark: </span>
                    {selected.decisionRemark}
                  </p>
                )}

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-semibold text-[#4A6580]">Supporting files</p>
                    {selected.status !== "approved" && selected.status !== "rejected" && (
                      <label
                        className={`inline-flex cursor-pointer items-center gap-1 rounded-[8px] bg-white px-2.5 py-1.5 hairline-border text-[11px] font-semibold text-[#16324F] ${
                          busy === selected.id ? "opacity-60" : ""
                        }`}
                      >
                        <Paperclip className="h-3 w-3" /> Attach file
                        <input
                          type="file"
                          className="hidden"
                          disabled={busy === selected.id}
                          onChange={(event) => {
                            const input = event.currentTarget;
                            const file = input.files?.[0];
                            if (!file) return;
                            void attach(selected, file).finally(() => {
                              input.value = "";
                            });
                          }}
                        />
                      </label>
                    )}
                  </div>
                  <p className="mt-1 text-[10px] text-[#7D8EA1]">Any format · 25 MB max per file.</p>
                  {selected.files.length === 0 ? (
                    <p className="mt-3 text-[11px] text-[#7D8EA1]">No files attached yet.</p>
                  ) : (
                    <ul className="mt-2 divide-y divide-[rgba(22,50,79,0.06)]">
                      {selected.files.map((file) => (
                        <li key={file.id} className="flex items-center justify-between gap-2 py-2">
                          <a
                            href={`/api/documents/preview?id=${encodeURIComponent(file.storagePath)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="min-w-0 truncate text-[11px] font-semibold text-[#16324F] hover:underline"
                          >
                            {file.name}
                          </a>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="text-[10px] text-[#7D8EA1]">{sizeLabel(file.sizeBytes)}</span>
                            {selected.status !== "approved" && selected.status !== "rejected" && (
                              <button
                                type="button"
                                onClick={() => setPendingFile({ row: selected, file })}
                                className="rounded-[6px] p-1 text-[#A64545] hover:bg-[#FBEAEA]"
                                title="Remove file"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {isUsg && selected.status === "under_review" && !selected.isOwn && (
                  <label className="block text-[11px] font-semibold text-[#4A6580]">
                    Remark (required when returning or rejecting)
                    <textarea
                      value={remark}
                      onChange={(event) => setRemark(event.target.value)}
                      rows={2}
                      placeholder="What should the council fix or know?"
                      className="mt-1 w-full rounded-[6px] hairline-border bg-white px-2.5 py-1.5 text-[12px] font-normal"
                    />
                  </label>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[rgba(22,50,79,0.08)] pt-3">
                  {selected.isOwn && (selected.status === "requested" || selected.status === "returned") && (
                    <button
                      type="button"
                      onClick={() => void submit(selected)}
                      disabled={busy === selected.id || selected.files.length === 0}
                      title={selected.files.length === 0 ? "Attach at least one supporting file first." : undefined}
                      className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#E7D3A1] px-3.5 py-2 text-[11px] font-semibold text-[#0D2135] hover:bg-[#DFC484] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {busy === selected.id
                        ? "Submitting…"
                        : isUsg
                          ? "Submit & auto-approve"
                          : "Submit for review"}
                    </button>
                  )}
                  {isUsg && !selected.isOwn && selected.status === "under_review" && (
                    <>
                      <button
                        type="button"
                        onClick={() => void decide(selected, "rejected")}
                        className="inline-flex items-center gap-1 rounded-[8px] bg-[#FBEAEA] px-3 py-2 text-[11px] font-semibold text-[#A64545] hover:bg-[#F7DADA]"
                      >
                        <X className="h-3.5 w-3.5" /> Reject
                      </button>
                      <button
                        type="button"
                        onClick={() => void decide(selected, "returned")}
                        className="inline-flex items-center gap-1 rounded-[8px] bg-white px-3 py-2 hairline-border text-[11px] font-semibold text-[#4A6580] hover:bg-[#F4F2EA]"
                      >
                        Return for changes
                      </button>
                      <button
                        type="button"
                        onClick={() => void decide(selected, "approved")}
                        className="inline-flex items-center gap-1 rounded-[8px] bg-[#E7D3A1] px-3.5 py-2 text-[11px] font-semibold text-[#0D2135] hover:bg-[#DFC484]"
                      >
                        <Check className="h-3.5 w-3.5" /> Approve
                      </button>
                    </>
                  )}
                  {selected.status === "approved" && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4F7A5A]">
                      <Check className="h-3.5 w-3.5" />
                      {selected.autoApproved ? "Approved — visible to all" : "Approved"}
                    </span>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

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
