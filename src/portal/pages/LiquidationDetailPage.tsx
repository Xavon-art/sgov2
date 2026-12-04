import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardList,
  FileText,
  Lock,
  Paperclip,
  RefreshCw,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { useAuth, useScope } from "../PortalContext";
import { useRealtimeSignals } from "@/lib/realtime";
import { uploadDocument } from "../upload";
import { DocumentPreviewModal } from "../components/ui/DocumentPreviewModal";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { LiquidationTrackerFull, stageBadgeClass, stageBadgeText } from "../components/budget/LiquidationTracker";
import {
  LiquidationItemsEditor,
  LiquidationItemsTable,
  draftFromItems,
  draftToPayload,
  draftTotal,
  type DraftItem,
} from "../components/budget/LiquidationItemsEditor";
import {
  canEditItems,
  canTurnIn,
  fileSize,
  LIQUIDATION_MAX_BYTES,
  liquidationStage,
  money,
  when,
  type LiquidationFile,
  type LiquidationRow,
} from "../components/budget/liquidationUtils";

type Payload = {
  ok?: boolean;
  liquidations?: LiquidationRow[];
  isUsg?: boolean;
  itemsTotal?: number;
  message?: string;
};

type Decision = "approved" | "rejected";

const noteClass =
  "mt-1 w-full rounded-[8px] hairline-border bg-[#FCFCFA] px-3 py-2 text-[12px] text-[#0D2135] focus:outline-none focus:ring-2 focus:ring-[#C9A24B]/40";

/**
 * Classroom-style turn-in page. USG assigns the report (title, instructions,
 * due date); the council only lists its expenses, attaches receipts, and turns
 * it in. USG then approves or denies what was turned in.
 */
export const LiquidationDetailPage: React.FC = () => {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const periodParam = searchParams.get("periodId") || "";
  const { pushToast, user } = useAuth();
  const { isUsg } = useScope();
  const spendHref = `/app/budget?tab=liquidation${
    periodParam ? `&periodId=${encodeURIComponent(periodParam)}` : ""
  }`;

  const [row, setRow] = useState<LiquidationRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [councilNote, setCouncilNote] = useState("");
  const [remark, setRemark] = useState("");
  const [draftItems, setDraftItems] = useState<DraftItem[]>([]);
  const [itemsDirty, setItemsDirty] = useState(false);
  const dirtyRef = useRef(false);
  const [preview, setPreview] = useState<{ id: string; name: string } | null>(null);
  const [pendingFile, setPendingFile] = useState<LiquidationFile | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const markDirty = (dirty: boolean) => {
    dirtyRef.current = dirty;
    setItemsDirty(dirty);
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const query = periodParam ? `?periodId=${encodeURIComponent(periodParam)}` : "";
      const res = await fetch(`/api/budget/liquidations${query}`, { cache: "no-store" });
      const payload = (await res.json().catch(() => ({}))) as Payload;
      if (!res.ok || !payload.ok) {
        throw new Error(payload.message ?? "Unable to load the report.");
      }
      const found = (payload.liquidations ?? []).find((item) => item.id === id) ?? null;
      setRow(found);
      if (found) {
        setCouncilNote((current) => (dirtyRef.current || current ? current : found.councilNote ?? ""));
        if (!dirtyRef.current) setDraftItems(draftFromItems(found.items));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load the report.");
    } finally {
      setLoading(false);
    }
  }, [id, periodParam]);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtimeSignals(user?.id ?? null, ["budget"], () => {
    void load();
  });

  const canSubmit = useMemo(() => Boolean(row && canTurnIn(row)), [row]);
  const canAttach = useMemo(() => Boolean(row && canEditItems(row)), [row]);
  const editableItems = useMemo(() => Boolean(row && canEditItems(row)), [row]);
  const canDelete = useMemo(() => {
    if (!row) return false;
    if (row.status === "requested" || row.status === "returned") {
      // USG removes its assignment; a council removes only a report it filed.
      return isUsg || row.requestedByMe === true;
    }
    // A denied report can be cleaned up by USG; an approved one is final.
    return isUsg && row.status === "rejected";
  }, [row, isUsg]);
  const liveTotal = editableItems ? draftTotal(draftItems) : Number(row?.itemsTotal ?? row?.amount ?? 0);

  const resetDrafts = (next: LiquidationRow | null) => {
    setDraftItems(draftFromItems(next?.items));
    setCouncilNote(next?.councilNote ?? "");
    markDirty(false);
  };

  const attach = async (file: File) => {
    if (!row) return;
    if (file.size > LIQUIDATION_MAX_BYTES) {
      pushToast("File too large", "Each supporting file must be 25 MB or less.", "error");
      return;
    }
    setBusy("attach");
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
      pushToast("Receipt attached", `${doc.name} is ready to turn in.`, "success");
      await load();
    } catch (err) {
      pushToast("Could not attach file", err instanceof Error ? err.message : "Please try again.", "error");
    } finally {
      setBusy("");
    }
  };

  const removeFile = async () => {
    if (!row || !pendingFile) return;
    setBusy("remove");
    try {
      const res = await fetch(
        `/api/budget/liquidations/${encodeURIComponent(row.id)}/files?fileId=${encodeURIComponent(pendingFile.id)}`,
        { method: "DELETE" },
      );
      const payload = (await res.json().catch(() => ({}))) as Payload;
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Could not remove the file.");
      setPendingFile(null);
      await load();
    } catch (err) {
      pushToast("Could not remove file", err instanceof Error ? err.message : "Please try again.", "error");
    } finally {
      setBusy("");
    }
  };

  const removeReport = async () => {
    if (!row) return;
    setBusy("delete");
    try {
      const res = await fetch(`/api/budget/liquidations/${encodeURIComponent(row.id)}`, {
        method: "DELETE",
      });
      const payload = (await res.json().catch(() => ({}))) as Payload;
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Could not delete the report.");
      setConfirmDelete(false);
      pushToast("Deleted", `${row.title} is no longer on the Spend page.`, "success");
      navigate(spendHref, { replace: true });
    } catch (err) {
      setConfirmDelete(false);
      pushToast("Could not delete", err instanceof Error ? err.message : "Please try again.", "error");
    } finally {
      setBusy("");
    }
  };

  /** Writes the expense list and returns the new total. */
  const persistItems = async (): Promise<number> => {
    if (!row) throw new Error("The report is not loaded.");
    const items = draftToPayload(draftItems);
    if (items.length === 0) throw new Error("List at least one expense before continuing.");
    const res = await fetch(`/api/budget/liquidations/${encodeURIComponent(row.id)}/items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items }),
    });
    const payload = (await res.json().catch(() => ({}))) as Payload;
    if (!res.ok || !payload.ok) {
      throw new Error(payload.message ?? "Could not save the expense list.");
    }
    markDirty(false);
    return Number(payload.itemsTotal ?? 0);
  };

  const saveItems = async () => {
    if (!row) return;
    setBusy("items");
    try {
      const total = await persistItems();
      pushToast("Expenses saved", `Total to liquidate: ${money(total)}.`, "success");
      await load();
    } catch (err) {
      pushToast("Could not save expenses", err instanceof Error ? err.message : "Please try again.", "error");
    } finally {
      setBusy("");
    }
  };

  const turnIn = async () => {
    if (!row) return;
    const items = draftToPayload(draftItems);
    if (items.length === 0) {
      pushToast("List your expenses", "Add at least one expense with an amount before turning in.", "warning");
      return;
    }
    if (row.files.length === 0) {
      pushToast(
        "Attach receipts",
        "A liquidation needs at least one receipt before it can be turned in.",
        "warning",
      );
      return;
    }
    setBusy("submit");
    try {
      await persistItems();
      const res = await fetch(`/api/budget/liquidations/${encodeURIComponent(row.id)}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ councilNote: councilNote.trim() }),
      });
      const payload = (await res.json().catch(() => ({}))) as Payload & { autoApproved?: boolean };
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Could not turn in the report.");
      pushToast(
        payload.autoApproved ? "Turned in · approved" : "Turned in",
        payload.autoApproved
          ? "The USG office's own report is approved and counts as spent."
          : "USG can now approve or deny the report.",
        "success",
      );
      resetDrafts(null);
      await load();
    } catch (err) {
      pushToast("Could not turn in", err instanceof Error ? err.message : "Please try again.", "error");
    } finally {
      setBusy("");
    }
  };

  const decide = async (decision: Decision) => {
    if (!row) return;
    if (decision === "rejected" && remark.trim().length < 2) {
      pushToast("Reason required", "Tell the council why the report was denied.", "warning");
      return;
    }
    setBusy(decision);
    try {
      const res = await fetch(`/api/budget/liquidations/${encodeURIComponent(row.id)}/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, remark: remark.trim() }),
      });
      const payload = (await res.json().catch(() => ({}))) as Payload;
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Could not save the decision.");
      pushToast(decision === "approved" ? "Approved" : "Denied", row.title, "success");
      setRemark("");
      await load();
    } catch (err) {
      pushToast("Could not save decision", err instanceof Error ? err.message : "Please try again.", "error");
    } finally {
      setBusy("");
    }
  };

  const backHref = spendHref;

  if (loading && !row) {
    return (
      <div className="mx-auto max-w-[880px] py-16 text-center text-[12px] text-[#7D8EA1]">
        Loading the report…
      </div>
    );
  }

  if (!row) {
    return (
      <div className="mx-auto flex max-w-[560px] flex-col items-center gap-3 py-20 text-center">
        <FileText className="h-8 w-8 text-[#A8822F]" />
        <h1 className="font-serif-title text-[24px] font-semibold text-[#0D2135]">Report not found</h1>
        <p className="text-[13px] text-[#4A6580]">
          {error ?? "This liquidation may belong to another budget period."}
        </p>
        <Link
          to="/app/budget"
          className="mt-2 inline-flex items-center gap-1.5 rounded-[8px] bg-[#16324F] px-4 py-2 text-[12px] font-semibold text-white hover:bg-[#0D2135]"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Spend
        </Link>
      </div>
    );
  }

  const stage = liquidationStage(row);
  const locked = row.status === "approved" || row.status === "rejected";
  const denied = row.status === "rejected";
  const isCoordinator = isUsg && !row.isOwn && row.status === "under_review";

  return (
    <div className="mx-auto flex max-w-[1040px] flex-col gap-5 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to={backHref}
          className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#4A6580] hover:text-[#0D2135]"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Spend
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {canDelete && (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-1.5 rounded-[8px] bg-white px-3 py-1.5 hairline-border text-[11px] font-semibold text-[#A64545] hover:bg-[#FBEAEA]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {isUsg && !row.isOwn ? "Delete assignment" : "Delete report"}
            </button>
          )}
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-[8px] bg-white px-3 py-1.5 hairline-border text-[11px] font-semibold text-[#4A6580] hover:bg-[#F4F2EA]"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
      </div>

      <section className="rounded-[16px] bg-white p-5 hairline-border sm:p-6">
        <div className="flex flex-wrap items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#E7D3A1]/60 text-[#16324F]">
            <ClipboardList className="h-6 w-6" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#A8822F]">
              {row.isOwn ? "Liquidation · Your council's report" : "Liquidation assigned to a council"}
            </p>
            <h1 className="font-serif-title text-[26px] font-semibold leading-tight text-[#0D2135]">
              {row.title}
            </h1>
            <p className="mt-1 text-[12px] text-[#4A6580]">
              {row.unitName ?? "Council"}
              {row.campusName ? ` · ${row.campusName}` : ""}
              {row.periodLabel ? ` · ${row.periodLabel}` : ""}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-[#7D8EA1]">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#0D2135] tabular-nums">
                {money(liveTotal)}
                <span className="font-normal text-[#7D8EA1]">
                  {editableItems ? "so far" : "to liquidate"}
                </span>
              </span>
              <span className="inline-flex items-center gap-1">
                <CalendarDays className="h-3.5 w-3.5" />
                {row.dueOn ? `Due ${when(row.dueOn)}` : "No due date"}
              </span>
              <span className="inline-flex items-center gap-1">
                <Paperclip className="h-3.5 w-3.5" />
                {row.files.length} file{row.files.length === 1 ? "" : "s"}
              </span>
            </div>
          </div>
          <span
            className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold ${stageBadgeClass(
              stage,
              row.status,
            )}`}
          >
            {stageBadgeText(row)}
          </span>
        </div>

        <div className="mt-5">
          <LiquidationTrackerFull row={row} />
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          <section className="rounded-[16px] bg-white p-5 hairline-border">
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-[14px] font-semibold text-[#0D2135]">
                {row.isOwn ? "What this report covers" : "Instructions from USG"}
              </h2>
              {!row.isOwn && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#F4F2EA] px-2 py-0.5 text-[10px] font-semibold text-[#7D8EA1]">
                  <Lock className="h-2.5 w-2.5" /> Read-only
                </span>
              )}
            </div>
            {row.note ? (
              <p className="mt-2 whitespace-pre-line text-[12px] leading-relaxed text-[#4A6580]">
                {row.note}
              </p>
            ) : (
              <p className="mt-2 text-[12px] text-[#7D8EA1]">
                {row.isOwn
                  ? "This report has no extra description."
                  : "USG did not add extra instructions. List the expenses for this request."}
              </p>
            )}
          </section>

          <section className="rounded-[16px] bg-white p-5 hairline-border">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-[14px] font-semibold text-[#0D2135]">Expenses</h2>
                <p className="text-[11px] text-[#7D8EA1]">
                  {editableItems
                    ? "Add one row per thing the council spent on. The total is deducted from the council's budget once USG approves."
                    : "What the council spent this budget on."}
                </p>
              </div>
              {editableItems && (
                <button
                  type="button"
                  onClick={() => void saveItems()}
                  disabled={busy === "items" || itemsDirty === false}
                  className="inline-flex items-center gap-1.5 rounded-[8px] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#16324F] hairline-border hover:bg-[#F4F2EA] disabled:opacity-40"
                >
                  {busy === "items" ? "Saving…" : "Save expenses"}
                </button>
              )}
            </div>

            {editableItems ? (
              <div className="mt-3">
                <LiquidationItemsEditor
                  items={draftItems}
                  disabled={busy === "items" || busy === "submit"}
                  onChange={(next) => {
                    setDraftItems(next);
                    markDirty(true);
                  }}
                />
                {itemsDirty && (
                  <p className="mt-2 text-[10px] text-[#A8822F]">
                    Unsaved changes — turn in will save them automatically.
                  </p>
                )}
              </div>
            ) : (
              <LiquidationItemsTable
                items={row.items}
                total={row.itemsTotal ?? row.amount}
                emptyLabel={
                  row.status === "approved"
                    ? "Approved before itemized expenses were required."
                    : "The council has not listed any expenses yet."
                }
              />
            )}
          </section>

          <section className="rounded-[16px] bg-white p-5 hairline-border">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[14px] font-semibold text-[#0D2135]">Receipts</h2>
                <p className="text-[11px] text-[#7D8EA1]">
                  Receipts, ORs, or photos · 25 MB max per file.
                </p>
              </div>
              {canAttach && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-white px-3 py-1.5 hairline-border text-[11px] font-semibold text-[#16324F] hover:bg-[#F4F2EA]">
                  <Paperclip className="h-3.5 w-3.5" />
                  {busy === "attach" ? "Uploading…" : "Attach receipt"}
                  <input
                    type="file"
                    className="hidden"
                    disabled={busy === "attach"}
                    onChange={(event) => {
                      const input = event.currentTarget;
                      const file = input.files?.[0];
                      if (!file) return;
                      void attach(file).finally(() => {
                        input.value = "";
                      });
                    }}
                  />
                </label>
              )}
            </div>

            {row.files.length === 0 ? (
              <div className="mt-4 rounded-[12px] border border-dashed border-[rgba(22,50,79,0.18)] bg-[#FAFAF7] px-4 py-8 text-center">
                <UploadIcon />
                <p className="mt-2 text-[12px] font-semibold text-[#0D2135]">No receipts yet</p>
                <p className="mt-0.5 text-[11px] text-[#7D8EA1]">
                  {canAttach
                    ? "Attach at least one receipt to unlock Turn in."
                    : "Nothing was attached to this report."}
                </p>
              </div>
            ) : (
              <ul className="mt-3 divide-y divide-[rgba(22,50,79,0.06)]">
                {row.files.map((file) => (
                  <li key={file.id} className="flex items-center justify-between gap-3 py-2.5">
                    <button
                      type="button"
                      onClick={() => setPreview({ id: file.storagePath, name: file.name })}
                      className="min-w-0 text-left"
                    >
                      <span className="block truncate text-[12px] font-semibold text-[#16324F] hover:underline">
                        {file.name}
                      </span>
                      <span className="block text-[10px] text-[#7D8EA1]">
                        {fileSize(file.sizeBytes)}
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setPreview({ id: file.storagePath, name: file.name })}
                        className="rounded-[6px] px-2 py-1 text-[10px] font-semibold text-[#4A6580] hover:bg-[#F4F2EA]"
                      >
                        View
                      </button>
                      {canAttach && (
                        <button
                          type="button"
                          onClick={() => setPendingFile(file)}
                          disabled={busy === "remove"}
                          className="rounded-[6px] p-1.5 text-[#A64545] hover:bg-[#FBEAEA] disabled:opacity-50"
                          title="Remove receipt"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside className="flex flex-col gap-4">
          {row.isOwn ? (
            <section className="rounded-[16px] border border-[#16324F]/15 bg-white p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-semibold text-[#0D2135]">Your work</h2>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${stageBadgeClass(
                    stage,
                    row.status,
                  )}`}
                >
                  {stageBadgeText(row)}
                </span>
              </div>

              <div className="mt-3 rounded-[12px] bg-[#F8FAFC] px-4 py-3">
                <div className="flex items-center gap-2">
                  {locked ? (
                    <CheckCircle2 className="h-4 w-4 text-[#4F7A5A]" />
                  ) : row.status === "under_review" ? (
                    <CheckCircle2 className="h-4 w-4 text-[#3C5D7E]" />
                  ) : (
                    <ClipboardList className="h-4 w-4 text-[#A8822F]" />
                  )}
                  <p className="text-[12px] font-semibold text-[#0D2135]">
                    {row.status === "approved"
                      ? "Approved"
                      : denied
                        ? "Denied"
                        : row.status === "under_review"
                          ? "Turned in — waiting for USG"
                          : row.status === "returned"
                            ? "Returned — update and turn in again"
                            : "Assigned — list expenses and attach receipts"}
                  </p>
                </div>
                <p className="mt-1 text-[11px] text-[#7D8EA1]">
                  {row.submittedAt ? `Turned in ${when(row.submittedAt)}` : "Not turned in yet"}
                  {row.decidedAt ? ` · Decided ${when(row.decidedAt)}` : ""}
                </p>
              </div>

              {row.decisionRemark && (
                <p className="mt-3 rounded-[8px] bg-[#F7EFD8] px-3 py-2 text-[11px] text-[#7A5B15]">
                  <span className="font-semibold">USG remark: </span>
                  {row.decisionRemark}
                </p>
              )}

              {canSubmit && (
                <>
                  <label className="mt-3 block text-[11px] font-semibold text-[#4A6580]">
                    Note to USG (optional)
                    <textarea
                      rows={3}
                      value={councilNote}
                      onChange={(event) => setCouncilNote(event.target.value)}
                      placeholder="Anything USG should know about these expenses?"
                      className={noteClass}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => void turnIn()}
                    disabled={busy === "submit" || row.files.length === 0 || draftToPayload(draftItems).length === 0}
                    title={
                      row.files.length === 0
                        ? "Attach at least one receipt first."
                        : draftToPayload(draftItems).length === 0
                          ? "List at least one expense first."
                          : undefined
                    }
                    className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-[8px] bg-[#16324F] px-4 py-2.5 text-[12px] font-semibold text-white hover:bg-[#0D2135] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {busy === "submit" ? "Turning in…" : isUsg ? "Turn in & approve" : "Turn in"}
                  </button>
                  <p className="mt-1.5 text-center text-[10px] text-[#7D8EA1]">
                    {row.files.length === 0
                      ? "Attach a receipt to enable Turn in."
                      : `Turning in locks the list at ${money(liveTotal)}.`}
                  </p>
                </>
              )}

              {row.status === "under_review" && (
                <p className="mt-3 rounded-[8px] bg-[#E8EFF7] px-3 py-2 text-[11px] text-[#3C5D7E]">
                  Waiting for USG to approve or deny. The expense list is locked while it is under
                  review.
                </p>
              )}
            </section>
          ) : isCoordinator ? (
            <section className="rounded-[16px] border border-[#16324F]/15 bg-white p-5">
              <h2 className="text-[15px] font-semibold text-[#0D2135]">Grade report</h2>
              <p className="mt-0.5 text-[11px] text-[#7D8EA1]">
                {row.unitName ?? "The council"} turned this in. Approve it to deduct{" "}
                <span className="font-semibold text-[#0D2135]">
                  {money(row.itemsTotal ?? row.amount)}
                </span>{" "}
                from their budget, or deny it with a reason.
              </p>

              {row.councilNote && (
                <p className="mt-3 rounded-[8px] bg-[#F8FAFC] px-3 py-2 text-[11px] text-[#4A6580]">
                  <span className="font-semibold text-[#0D2135]">Note from council: </span>
                  {row.councilNote}
                </p>
              )}

              <label className="mt-3 block text-[11px] font-semibold text-[#4A6580]">
                Reason {`(required to deny)`}
                <textarea
                  rows={4}
                  value={remark}
                  onChange={(event) => setRemark(event.target.value)}
                  placeholder="What should the council know?"
                  className={noteClass}
                />
              </label>

              <div className="mt-3 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => void decide("approved")}
                  disabled={Boolean(busy)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-[8px] bg-[#E7D3A1] px-4 py-2.5 text-[12px] font-semibold text-[#0D2135] hover:bg-[#DFC484] disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" />
                  {busy === "approved" ? "Approving…" : "Approve"}
                </button>
                <button
                  type="button"
                  onClick={() => void decide("rejected")}
                  disabled={Boolean(busy)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-[8px] bg-[#FBEAEA] px-4 py-2.5 text-[12px] font-semibold text-[#A64545] hover:bg-[#F7DADA] disabled:opacity-50"
                >
                  <X className="h-3.5 w-3.5" />
                  {busy === "rejected" ? "Denying…" : "Deny"}
                </button>
              </div>
            </section>
          ) : (
            <section className="rounded-[16px] border border-[#16324F]/15 bg-white p-5">
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-[15px] font-semibold text-[#0D2135]">
                  {row.status === "requested" || row.status === "returned"
                    ? "Waiting for the council"
                    : row.status === "under_review"
                      ? "Turned in"
                      : denied
                        ? "Denied"
                        : "Approved"}
                </h2>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${stageBadgeClass(
                    stage,
                    row.status,
                  )}`}
                >
                  {stageBadgeText(row)}
                </span>
              </div>
              {row.status === "requested" || row.status === "returned" ? (
                <p className="mt-1 text-[12px] text-[#4A6580]">
                  {row.unitName ?? "The council"} has not turned this report in yet. The expense list
                  and receipts update here live.
                </p>
              ) : row.status === "under_review" ? (
                <p className="mt-1 text-[12px] text-[#4A6580]">
                  {row.unitName ?? "The council"} turned this in. Open it to approve or deny.
                </p>
              ) : (
                <p className="mt-1 text-[12px] text-[#4A6580]">
                  {row.status === "approved"
                    ? `Approved on ${when(row.decidedAt)}. ${money(
                        row.itemsTotal ?? row.amount,
                      )} was deducted from the council's budget.`
                    : `Denied on ${when(row.decidedAt)}.`}
                </p>
              )}
              <div className="mt-3 rounded-[12px] bg-[#F8FAFC] px-4 py-3">
                <p className="text-[11px] text-[#7D8EA1]">
                  {row.dueOn ? `Due ${when(row.dueOn)}` : "No due date"}
                </p>
              </div>
              {row.councilNote && (
                <p className="mt-3 rounded-[8px] bg-[#F8FAFC] px-3 py-2 text-[11px] text-[#4A6580]">
                  <span className="font-semibold text-[#0D2135]">Note from council: </span>
                  {row.councilNote}
                </p>
              )}
              {row.decisionRemark && (
                <p className="mt-3 rounded-[8px] bg-[#F7EFD8] px-3 py-2 text-[11px] text-[#7A5B15]">
                  <span className="font-semibold">Remark: </span>
                  {row.decisionRemark}
                </p>
              )}
            </section>
          )}

          {row.status === "approved" && (
            <section className="rounded-[16px] border border-[#4F7A5A]/25 bg-[#EAF2EC] p-4">
              <p className="flex items-center gap-1.5 text-[12px] font-semibold text-[#4F7A5A]">
                <CheckCircle2 className="h-4 w-4" /> Approved
              </p>
              <p className="mt-1 text-[11px] text-[#4A6580]">
                {row.autoApproved
                  ? "Approved automatically because the USG office filed it."
                  : `${money(row.itemsTotal ?? row.amount)} counts as spent for ${
                      row.unitName ?? "the council"
                    }.`}
              </p>
            </section>
          )}
        </aside>
      </div>

      {error && (
        <p className="flex items-start gap-2 rounded-[10px] border border-[#A64545]/25 bg-[#FBEAEA] px-3.5 py-2.5 text-[11px] font-medium text-[#A64545]">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {error}
        </p>
      )}

      <DocumentPreviewModal doc={preview} onClose={() => setPreview(null)} />
      <ConfirmDialog
        open={Boolean(pendingFile)}
        title="Remove this receipt?"
        message={pendingFile ? `${pendingFile.name} will be removed from the report.` : ""}
        confirmLabel="Remove"
        destructive
        loading={busy === "remove"}
        onConfirm={() => void removeFile()}
        onCancel={() => setPendingFile(null)}
      />
      <ConfirmDialog
        open={confirmDelete}
        title={isUsg && !row.isOwn ? "Delete this assignment?" : "Delete this report?"}
        message={`${row.title} will be removed from Spend. This cannot be undone.`}
        confirmLabel="Delete"
        destructive
        loading={busy === "delete"}
        onConfirm={() => void removeReport()}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
};

const UploadIcon = () => (
  <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-[#F4F2EA] text-[#A8822F]">
    <Paperclip className="h-4 w-4" />
  </span>
);
