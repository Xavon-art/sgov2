import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardList,
  FileText,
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
  message?: string;
};

type Decision = "approved" | "returned" | "rejected";

const noteClass =
  "mt-1 w-full rounded-[8px] hairline-border bg-[#FCFCFA] px-3 py-2 text-[12px] text-[#0D2135] focus:outline-none focus:ring-2 focus:ring-[#C9A24B]/40";

/**
 * Classroom-style turn-in page. The council attaches receipts, turns the
 * report in, and USG grades it with a remark. One page for both sides.
 */
export const LiquidationDetailPage: React.FC = () => {
  const { id = "" } = useParams();
  const [searchParams] = useSearchParams();
  const periodParam = searchParams.get("periodId") || "";
  const { pushToast, user } = useAuth();
  const { isUsg } = useScope();

  const [row, setRow] = useState<LiquidationRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [remark, setRemark] = useState("");
  const [preview, setPreview] = useState<{ id: string; name: string } | null>(null);
  const [pendingFile, setPendingFile] = useState<LiquidationFile | null>(null);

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
      if (found) setNote(found.note ?? "");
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
  const canAttach = useMemo(
    () =>
      Boolean(
        row &&
          row.isOwn &&
          row.status !== "approved" &&
          row.status !== "rejected",
      ),
    [row],
  );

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
      pushToast("File attached", `${doc.name} is ready to turn in.`, "success");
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

  const turnIn = async () => {
    if (!row) return;
    if (row.files.length === 0) {
      pushToast(
        "Attach supporting files",
        "A liquidation needs at least one file before it can be turned in.",
        "warning",
      );
      return;
    }
    setBusy("submit");
    try {
      const res = await fetch(`/api/budget/liquidations/${encodeURIComponent(row.id)}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: note.trim() }),
      });
      const payload = (await res.json().catch(() => ({}))) as Payload & { autoApproved?: boolean };
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Could not turn in the report.");
      pushToast(
        payload.autoApproved ? "Turned in · auto-approved" : "Turned in",
        payload.autoApproved
          ? "The USG office's own filing is approved and visible to all councils."
          : "USG will grade the supporting files.",
        "success",
      );
      await load();
    } catch (err) {
      pushToast("Could not turn in", err instanceof Error ? err.message : "Please try again.", "error");
    } finally {
      setBusy("");
    }
  };

  const decide = async (decision: Decision) => {
    if (!row) return;
    if (decision !== "approved" && remark.trim().length < 2) {
      pushToast("Remark required", "Tell the council why it was returned or rejected.", "warning");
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
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Could not save the grade.");
      pushToast(
        decision === "approved" ? "Graded" : decision === "returned" ? "Returned" : "Rejected",
        row.title,
        "success",
      );
      setRemark("");
      await load();
    } catch (err) {
      pushToast("Could not save grade", err instanceof Error ? err.message : "Please try again.", "error");
    } finally {
      setBusy("");
    }
  };

  const backHref = `/app/budget?tab=liquidation${
    periodParam ? `&periodId=${encodeURIComponent(periodParam)}` : ""
  }`;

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
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-[8px] bg-white px-3 py-1.5 hairline-border text-[11px] font-semibold text-[#4A6580] hover:bg-[#F4F2EA]"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      <section className="rounded-[16px] bg-white p-5 hairline-border sm:p-6">
        <div className="flex flex-wrap items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#E7D3A1]/60 text-[#16324F]">
            <ClipboardList className="h-6 w-6" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#A8822F]">
              Liquidation · {row.isOwn ? "Your filing" : "Assigned to a council"}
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
                {money(row.amount)}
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
            <h2 className="text-[14px] font-semibold text-[#0D2135]">Instructions</h2>
            {row.note ? (
              <p className="mt-2 whitespace-pre-line text-[12px] leading-relaxed text-[#4A6580]">
                {row.note}
              </p>
            ) : (
              <p className="mt-2 text-[12px] text-[#7D8EA1]">
                {row.isOwn
                  ? "This report has no extra instructions."
                  : "USG did not add extra instructions. Attach the receipts for this period."}
              </p>
            )}
          </section>

          <section className="rounded-[16px] bg-white p-5 hairline-border">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[14px] font-semibold text-[#0D2135]">Supporting files</h2>
                <p className="text-[11px] text-[#7D8EA1]">
                  Receipts, ORs, or photos · 25 MB max per file.
                </p>
              </div>
              {canAttach && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-white px-3 py-1.5 hairline-border text-[11px] font-semibold text-[#16324F] hover:bg-[#F4F2EA]">
                  <Paperclip className="h-3.5 w-3.5" />
                  {busy === "attach" ? "Uploading…" : "Attach file"}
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
                <p className="mt-2 text-[12px] font-semibold text-[#0D2135]">No files attached</p>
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
                          title="Remove file"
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
                      ? "Graded — approved"
                      : row.status === "rejected"
                        ? "Graded — rejected"
                        : row.status === "under_review"
                          ? "Turned in"
                          : row.status === "returned"
                            ? "Returned — revise and turn in again"
                            : "Assigned — attach files to start"}
                  </p>
                </div>
                <p className="mt-1 text-[11px] text-[#7D8EA1]">
                  {row.submittedAt
                    ? `Turned in ${when(row.submittedAt)}`
                    : "Not turned in yet"}
                  {row.decidedAt ? ` · Graded ${when(row.decidedAt)}` : ""}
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
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                      placeholder="Anything USG should know about these receipts?"
                      className={noteClass}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => void turnIn()}
                    disabled={busy === "submit" || row.files.length === 0}
                    title={row.files.length === 0 ? "Attach at least one supporting file first." : undefined}
                    className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-[8px] bg-[#16324F] px-4 py-2.5 text-[12px] font-semibold text-white hover:bg-[#0D2135] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {busy === "submit"
                      ? "Turning in…"
                      : isUsg
                        ? "Turn in & auto-approve"
                        : "Turn in"}
                  </button>
                  <p className="mt-1.5 text-center text-[10px] text-[#7D8EA1]">
                    {row.files.length === 0
                      ? "Attach a file to enable Turn in."
                      : "Turn in sends this report to USG."}
                  </p>
                </>
              )}

              {row.status === "under_review" && (
                <p className="mt-3 rounded-[8px] bg-[#E8EFF7] px-3 py-2 text-[11px] text-[#3C5D7E]">
                  Waiting for USG to grade the report. You can still add files while it is under
                  review.
                </p>
              )}
            </section>
          ) : isCoordinator ? (
            <section className="rounded-[16px] border border-[#16324F]/15 bg-white p-5">
              <h2 className="text-[15px] font-semibold text-[#0D2135]">Grade report</h2>
              <p className="mt-0.5 text-[11px] text-[#7D8EA1]">
                {row.unitName ?? "The council"} turned this in. Approve it, return it for changes,
                or reject it.
              </p>

              <label className="mt-3 block text-[11px] font-semibold text-[#4A6580]">
                Remark {`(required to return or reject)`}
                <textarea
                  rows={4}
                  value={remark}
                  onChange={(event) => setRemark(event.target.value)}
                  placeholder="What should the council fix or know?"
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
                  {busy === "approved" ? "Approving…" : "Approve & grade"}
                </button>
                <button
                  type="button"
                  onClick={() => void decide("returned")}
                  disabled={Boolean(busy)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-[8px] bg-white px-4 py-2.5 hairline-border text-[12px] font-semibold text-[#4A6580] hover:bg-[#F4F2EA] disabled:opacity-50"
                >
                  Return for changes
                </button>
                <button
                  type="button"
                  onClick={() => void decide("rejected")}
                  disabled={Boolean(busy)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-[8px] bg-[#FBEAEA] px-4 py-2.5 text-[12px] font-semibold text-[#A64545] hover:bg-[#F7DADA] disabled:opacity-50"
                >
                  <X className="h-3.5 w-3.5" />
                  {busy === "rejected" ? "Rejecting…" : "Reject"}
                </button>
              </div>
            </section>
          ) : (
            <section className="rounded-[16px] border border-[#16324F]/15 bg-white p-5">
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-[15px] font-semibold text-[#0D2135]">
                  {row.status === "requested" || row.status === "returned"
                    ? "Waiting for the council"
                    : "Graded"}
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
                  {row.unitName ?? "The council"} has not turned this report in yet. Its status and
                  files update here automatically.
                </p>
              ) : (
                <p className="mt-1 text-[12px] text-[#4A6580]">
                  {row.status === "approved"
                    ? `Approved on ${when(row.decidedAt)}. This report counts toward the council's spend.`
                    : `Rejected on ${when(row.decidedAt)}.`}
                </p>
              )}
              <div className="mt-3 rounded-[12px] bg-[#F8FAFC] px-4 py-3">
                <p className="text-[11px] text-[#7D8EA1]">
                  {row.dueOn ? `Due ${when(row.dueOn)}` : "No due date"}
                </p>
              </div>
              {row.status === "returned" && (
                <p className="mt-3 rounded-[8px] bg-[#F7EFD8] px-3 py-2 text-[11px] text-[#7A5B15]">
                  Returned for changes. Waiting for {row.unitName ?? "the council"} to turn it in
                  again.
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
                <CheckCircle2 className="h-4 w-4" /> Graded and approved
              </p>
              <p className="mt-1 text-[11px] text-[#4A6580]">
                {row.autoApproved
                  ? "Auto-approved because it was filed by the USG office."
                  : "This report now counts toward the council's spend."}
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
        title="Remove this file?"
        message={pendingFile ? `${pendingFile.name} will be removed from the report.` : ""}
        confirmLabel="Remove"
        destructive
        loading={busy === "remove"}
        onConfirm={() => void removeFile()}
        onCancel={() => setPendingFile(null)}
      />
    </div>
  );
};

const UploadIcon = () => (
  <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-[#F4F2EA] text-[#A8822F]">
    <Paperclip className="h-4 w-4" />
  </span>
);
