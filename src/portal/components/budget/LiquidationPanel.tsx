import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, FileText, Paperclip, Plus, RefreshCw, Receipt, ClipboardList, Trash2 } from "lucide-react";
import { LiquidationTracker, stageBadgeClass, stageBadgeText } from "./LiquidationTracker";
import {
  liquidationStage,
  money,
  when,
  type LiquidationRow,
} from "./liquidationUtils";

type Payload = {
  ok?: boolean;
  liquidations?: LiquidationRow[];
  isUsg?: boolean;
  message?: string;
};

type Filter = "all" | "assigned" | "turned_in" | "graded";

const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: "all", label: "All" },
  { key: "assigned", label: "Assigned" },
  { key: "turned_in", label: "Turned in" },
  { key: "graded", label: "Decided" },
];

/**
 * Spend now mirrors Classroom's classwork stream: one card per liquidation
 * report, a status chip, and a three-step Assigned → Turned in → Graded
 * tracker. Opening a card goes to the dedicated turn-in page.
 */
export const LiquidationPanel: React.FC<{
  isUsg: boolean;
  periodId: string;
  units: Array<{ unitId: string; unitName?: string; campusName?: string }>;
  pushToast: (title: string, body?: string, tone?: "success" | "error" | "warning") => void;
  onChanged: () => void;
  selfUnitName?: string;
  refreshKey?: number;
}> = ({ isUsg, periodId, units, pushToast, refreshKey }) => {
  const [allRows, setAllRows] = useState<LiquidationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>("all");
  const [pendingDelete, setPendingDelete] = useState<LiquidationRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deletePhrase, setDeletePhrase] = useState("");
  const [deleteReason, setDeleteReason] = useState("");
  const openDelete = (row: LiquidationRow) => {
    setPendingDelete(row);
    setDeletePhrase("");
    setDeleteReason("");
  };
  const closeDelete = () => {
    setPendingDelete(null);
    setDeletePhrase("");
    setDeleteReason("");
  };
  const deletePhraseOk = deletePhrase.trim().toLowerCase().replace(/\s+/g, " ") === "delete record";
  const deleteReasonOk = deleteReason.trim().length >= 5;
  const canDelete = Boolean(pendingDelete) && deletePhraseOk && deleteReasonOk && !deleting;
  const skipFirstRefresh = useRef(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const query = periodId ? `?periodId=${encodeURIComponent(periodId)}` : "";
      const res = await fetch(`/api/budget/liquidations${query}`, { cache: "no-store" });
      const payload = (await res.json().catch(() => ({}))) as Payload;
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Unable to load liquidations.");
      setAllRows(payload.liquidations ?? []);
    } catch (error) {
      pushToast(
        "Could not load liquidations",
        error instanceof Error ? error.message : "Please try again.",
        "error",
      );
    } finally {
      setLoading(false);
    }
  }, [periodId, pushToast]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (skipFirstRefresh.current) {
      skipFirstRefresh.current = false;
      return;
    }
    void load();
  }, [refreshKey, load]);

  /**
   * The server already scopes a council to its own units. Filtering again here
   * keeps a cached/older payload from leaking another council's report.
   */
  const rows = useMemo(() => {
    if (isUsg) return allRows;
    const ownUnitIds = new Set(units.map((unit) => unit.unitId));
    if (ownUnitIds.size === 0) return allRows;
    return allRows.filter((row) => ownUnitIds.has(row.unitId));
  }, [allRows, isUsg, units]);

  const counts = useMemo(() => {
    const next = { all: rows.length, assigned: 0, turned_in: 0, graded: 0 };
    for (const row of rows) {
      const stage = liquidationStage(row);
      if (stage === "assigned" || stage === "returned") next.assigned += 1;
      else if (stage === "turned_in") next.turned_in += 1;
      else next.graded += 1;
    }
    return next;
  }, [rows]);

  const visible = useMemo(() => {
    if (filter === "all") return rows;
    if (filter === "graded") return rows.filter((r) => liquidationStage(r) === "graded");
    if (filter === "turned_in") return rows.filter((r) => liquidationStage(r) === "turned_in");
    return rows.filter((r) => {
      const stage = liquidationStage(r);
      return stage === "assigned" || stage === "returned";
    });
  }, [rows, filter]);

  const periodQuery = periodId ? `?periodId=${encodeURIComponent(periodId)}` : "";
  const newHref = `/app/budget/liquidations/new${periodQuery}`;

  /** Mirrors the server rule so the button only shows when it can succeed. */
  const canDeleteRow = (row: LiquidationRow): boolean => {
    if (row.status === "requested" || row.status === "returned") {
      // USG removes its assignment; a council removes only a report it filed.
      return isUsg || row.requestedByMe === true;
    }
    return isUsg && (row.status === "rejected" || row.status === "approved");
  };

  const deleteRow = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      const res = await fetch(
        `/api/budget/liquidations/${encodeURIComponent(pendingDelete.id)}`,
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: deleteReason.trim() }),
        },
      );
      const payload = (await res.json().catch(() => ({}))) as Payload;
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Could not delete the report.");
      pushToast("Deleted", `${pendingDelete.title} is no longer on Spend. The move was written to the audit log.`, "success");
      closeDelete();
      await load();
    } catch (error) {
      closeDelete();
      pushToast(
        "Could not delete report",
        error instanceof Error ? error.message : "Please try again.",
        "error",
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-serif-title text-[20px] font-semibold text-[#0D2135]">
            Liquidation reports
          </h2>
          <p className="text-[12px] text-[#4A6580]">
            {isUsg
              ? "Assign a report to a council, then approve or deny what they turn in."
              : "USG assignments land here as read-only. List your expenses, attach receipts, and turn in."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            title="Refresh reports"
            aria-label="Refresh reports"
            className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] bg-white hairline-border text-[#4A6580] hover:bg-[#F4F2EA]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          {isUsg ? (
            <>
              <Link
                to={newHref}
                className="inline-flex items-center gap-1.5 rounded-[8px] bg-white px-3 py-2 hairline-border text-[11px] font-semibold text-[#16324F] hover:bg-[#F4F2EA]"
              >
                <Plus className="w-3.5 h-3.5" /> File USG report
              </Link>
              <Link
                to={`/app/budget/liquidations/request${periodQuery}`}
                className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#E7D3A1] px-3.5 py-2 text-[11px] font-semibold text-[#0D2135] hover:bg-[#DFC484]"
              >
                <FileText className="w-3.5 h-3.5" /> Assign report
              </Link>
            </>
          ) : (
            <Link
              to={newHref}
              className="inline-flex items-center gap-1.5 rounded-[8px] bg-white px-3 py-2 text-[11px] font-semibold text-[#16324F] hairline-border hover:bg-[#F4F2EA]"
            >
              <Plus className="w-3.5 h-3.5" /> File own report
            </Link>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {FILTERS.map((item) => {
          const active = filter === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setFilter(item.key)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                active
                  ? "bg-[#16324F] text-white"
                  : "bg-white text-[#4A6580] hairline-border hover:bg-[#F4F2EA]"
              }`}
            >
              {item.label}
              <span
                className={`rounded-full px-1.5 text-[10px] ${
                  active ? "bg-white/20" : "bg-[#F4F2EA] text-[#7D8EA1]"
                }`}
              >
                {counts[item.key]}
              </span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="rounded-[16px] bg-white p-10 text-center hairline-border">
          <p className="text-[12px] text-[#7D8EA1]">Loading reports…</p>
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-[16px] bg-white p-10 text-center hairline-border">
          <ClipboardList className="mx-auto h-8 w-8 text-[#C9A24B]" />
          <h3 className="mt-3 text-[14px] font-semibold text-[#0D2135]">
            {rows.length === 0 ? "No liquidation reports yet" : `Nothing under ${filter === "assigned" ? "Assigned" : filter === "turned_in" ? "Turned in" : "Decided"}`}
          </h3>
          <p className="mx-auto mt-1 max-w-[440px] text-[11px] text-[#7D8EA1]">
            {rows.length === 0
              ? isUsg
                ? "Assign a report to a council. Their submission shows up here for approval."
                : "USG has not assigned a liquidation yet. You can also file your council's own report."
              : "Switch the filter to see the other reports."}
          </p>
          {rows.length === 0 && (
            <Link
              to={
                isUsg
                  ? `/app/budget/liquidations/request${periodQuery}`
                  : newHref
              }
              className="mt-4 inline-flex items-center gap-1.5 rounded-[8px] bg-[#E7D3A1] px-3 py-2 text-[11px] font-semibold text-[#0D2135] hover:bg-[#DFC484]"
            >
              {isUsg ? (
                <>
                  <FileText className="h-3.5 w-3.5" /> Assign report
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" /> File own report
                </>
              )}
            </Link>
          )}
        </div>
      ) : (
        visible.map((row) => {
          const stage = liquidationStage(row);
          const href = `/app/budget/liquidations/${encodeURIComponent(row.id)}${periodQuery}`;
          return (
            <div
              key={row.id}
              className="group relative rounded-[16px] bg-white p-4 hairline-border transition-shadow hover:shadow-[0_10px_30px_rgba(13,33,53,0.06)] sm:p-5"
            >
              <Link
                to={href}
                aria-label={`Open ${row.title}`}
                className="absolute inset-0 rounded-[16px]"
              />
              <div className="pointer-events-none relative flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#E7D3A1]/60 text-[#16324F]">
                  <ClipboardList className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-serif-title text-[17px] font-semibold leading-snug text-[#0D2135] group-hover:underline">
                        {row.title}
                      </h3>
                      <p className="mt-0.5 text-[11px] text-[#7D8EA1]">
                        {row.unitName ?? "Council"}
                        {row.campusName ? ` · ${row.campusName}` : ""}
                        {row.amount > 0 ? ` · ${money(row.amount)}` : " · No amount yet"}
                        {row.periodLabel ? ` · ${row.periodLabel}` : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${stageBadgeClass(
                          stage,
                          row.status,
                        )}`}
                      >
                        {stageBadgeText(row)}
                      </span>
                      {canDeleteRow(row) && (
                        <button
                          type="button"
                          title={isUsg && !row.isOwn ? "Delete assignment" : "Delete report"}
                          aria-label={isUsg && !row.isOwn ? "Delete assignment" : "Delete report"}
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            openDelete(row);
                          }}
                          className="pointer-events-auto relative z-10 rounded-[6px] p-1 text-[#A64545] hover:bg-[#FBEAEA]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
                    <LiquidationTracker row={row} />
                    <span className="inline-flex items-center gap-1 text-[10px] text-[#7D8EA1]">
                      <CalendarDays className="h-3 w-3" />
                      {row.dueOn ? `Due ${when(row.dueOn)}` : "No due date"}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10px] text-[#7D8EA1]">
                      <Receipt className="h-3 w-3" />
                      {(row.items?.length ?? 0)} expense{(row.items?.length ?? 0) === 1 ? "" : "s"}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10px] text-[#7D8EA1]">
                      <Paperclip className="h-3 w-3" />
                      {row.files.length} file{row.files.length === 1 ? "" : "s"}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          );
        })
      )}
    </div>
    {pendingDelete && (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-4 no-print"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-liquidation-title"
      >
        <div className="fixed inset-0 bg-[#0D2135]/40" onClick={closeDelete} />
        <div className="relative z-10 w-full max-w-md rounded-[16px] bg-white p-6 hairline-border">
          <h3 id="delete-liquidation-title" className="font-serif-title text-[20px] font-semibold text-[#0D2135]">
            {pendingDelete.status === "approved"
              ? "Delete this spent record?"
              : isUsg && !pendingDelete.isOwn
                ? "Delete this assignment?"
                : "Delete this report?"}
          </h3>
          <p className="mt-2 text-[13px] leading-relaxed text-[#4A6580]">
            {pendingDelete.title} will be removed from Spend
            {pendingDelete.files.length > 0 ? " along with its files" : ""}. This move is written to the audit log.
          </p>
          <label className="mt-4 block text-[11px] font-semibold text-[#4A6580]">
            Type <span className="font-mono text-[#A64545]">delete record</span> to confirm
            <input
              value={deletePhrase}
              onChange={(event) => setDeletePhrase(event.target.value)}
              placeholder="delete record"
              autoComplete="off"
              className="mt-1 w-full rounded-[6px] bg-white px-2.5 py-1.5 text-[12px] hairline-border"
            />
          </label>
          <label className="mt-3 block text-[11px] font-semibold text-[#4A6580]">
            Reason (required)
            <textarea
              value={deleteReason}
              onChange={(event) => setDeleteReason(event.target.value)}
              placeholder="Why is this record being deleted?"
              rows={3}
              maxLength={500}
              className="mt-1 w-full resize-y rounded-[6px] bg-white px-2.5 py-1.5 text-[12px] hairline-border"
            />
          </label>
          <p className="mt-1 text-[10px] text-[#7D8EA1]">
            {deleteReasonOk ? `${deleteReason.trim().length}/500 characters` : "At least 5 characters."}
          </p>
          <div className="mt-5 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={closeDelete}
              disabled={deleting}
              className="rounded-[8px] bg-[#F4F2EA] px-4 py-2 text-[12px] font-medium text-[#16324F] hover:bg-[#EAE7DC] disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canDelete}
              onClick={() => void deleteRow()}
              className="rounded-[8px] bg-[#A64545] px-4 py-2 text-[12px] font-semibold text-white hover:bg-[#8E3939] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {deleting ? "Deleting…" : "Delete record"}
            </button>
          </div>
        </div>
      </div>
    )}
    </>
  );
};
