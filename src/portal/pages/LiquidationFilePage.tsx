import React, { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronLeft,
  ClipboardList,
  FileText,
  Paperclip,
  Plus,
  Send,
  Trash2,
  Wallet,
} from "lucide-react";
import { useAuth, usePortal } from "../PortalContext";
import { uploadDocument } from "../upload";
import { ProgressSteps } from "../components/ui/ProgressSteps";
import { LiquidationItemsEditor, newDraftItem, draftToPayload, draftTotal, type DraftItem } from "../components/budget/LiquidationItemsEditor";
import { fileSize, LIQUIDATION_MAX_BYTES, money } from "../components/budget/liquidationUtils";

type Period = { id: string; label: string; status: string; startsOn: string; endsOn: string };
type Overview = {
  ok?: boolean;
  period?: Period | null;
  isUsg?: boolean;
  message?: string;
};

const inputClass =
  "mt-1 w-full rounded-[8px] hairline-border bg-[#FCFCFA] px-3 py-2 text-[13px] text-[#0D2135] focus:outline-none focus:ring-2 focus:ring-[#C9A24B]/40";

/**
 * Classroom-style "turn in" composer for a liquidation the council files on
 * its own: details → expenses → receipts → review, then it goes to USG.
 */
export const LiquidationFilePage: React.FC = () => {
  const navigate = useNavigate();
  const { pushToast } = useAuth();
  const portal = usePortal();
  const [searchParams] = useSearchParams();
  const periodParam = searchParams.get("periodId") || "";

  const [step, setStep] = useState(1);
  const [period, setPeriod] = useState<Period | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [draftItems, setDraftItems] = useState<DraftItem[]>([newDraftItem()]);
  const [files, setFiles] = useState<File[]>([]);

  const councilName = portal.ownCouncil?.name ?? (portal.isUsg ? "USG office" : "Your council");
  const total = draftTotal(draftItems);
  const payloadItems = draftToPayload(draftItems);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const query = periodParam ? `?periodId=${encodeURIComponent(periodParam)}` : "";
        const res = await fetch(`/api/budget/overview${query}`, { cache: "no-store" });
        const payload = (await res.json().catch(() => ({}))) as Overview;
        if (cancelled) return;
        if (res.ok && payload.ok) setPeriod(payload.period ?? null);
        else setError(payload.message ?? "Could not load the budget period.");
      } catch {
        if (!cancelled) setError("Could not load the budget period.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [periodParam]);

  const totalFiles = files.length;

  const periodQuery = period?.id
    ? `?periodId=${encodeURIComponent(period.id)}`
    : periodParam
      ? `?periodId=${encodeURIComponent(periodParam)}`
      : "";

  const addFiles = async (list: FileList | null) => {
    if (!list) return;
    const copies: File[] = [];
    for (const file of Array.from(list)) {
      if (file.size > LIQUIDATION_MAX_BYTES) {
        pushToast("File too large", `${file.name} is over the 25 MB limit.`, "error");
        continue;
      }
      const buffer = await file.arrayBuffer();
      copies.push(new File([buffer], file.name, { type: file.type, lastModified: file.lastModified }));
    }
    if (copies.length > 0) setFiles((current) => [...current, ...copies]);
  };

  const goToStep = (next: number) => {
    if (next > 1 && title.trim().length < 4) {
      setError("Give the liquidation a clear title (at least 4 characters).");
      setStep(1);
      return;
    }
    if (next > 2 && (payloadItems.length === 0 || total <= 0)) {
      setError("List at least one expense with an amount above zero.");
      setStep(2);
      return;
    }
    if (next > 3 && files.length === 0) {
      setError("Attach at least one receipt or supporting file before turning in.");
      setStep(3);
      return;
    }
    setError(null);
    setStep(next);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!period) {
      setError("No budget period is open yet.");
      return;
    }
    if (title.trim().length < 4) {
      setError("Give the liquidation a clear title (at least 4 characters).");
      setStep(1);
      return;
    }
    if (payloadItems.length === 0 || total <= 0) {
      setError("List at least one expense with an amount above zero.");
      setStep(2);
      return;
    }
    if (files.length === 0) {
      setError("Attach at least one receipt or supporting file before turning in.");
      setStep(3);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const createRes = await fetch("/api/budget/liquidations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          periodId: period.id,
          self: true,
          title: title.trim(),
          note: note.trim(),
          amount: 0,
          dueOn: null,
        }),
      });
      const created = (await createRes.json().catch(() => ({}))) as {
        ok?: boolean;
        id?: string;
        message?: string;
      };
      if (!createRes.ok || !created.ok || !created.id) {
        throw new Error(created.message ?? "Could not create the liquidation.");
      }

      const itemsRes = await fetch(
        `/api/budget/liquidations/${encodeURIComponent(created.id)}/items`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items: payloadItems }),
        },
      );
      const itemsPayload = (await itemsRes.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
      };
      if (!itemsRes.ok || !itemsPayload.ok) {
        throw new Error(itemsPayload.message ?? "Could not save the expense list.");
      }

      for (const file of files) {
        const doc = await uploadDocument(file, created.id, "liquidation");
        const fileRes = await fetch(
          `/api/budget/liquidations/${encodeURIComponent(created.id)}/files`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              storagePath: doc.storagePath,
              originalName: doc.name,
              mimeType: doc.mime,
              sizeBytes: doc.size,
            }),
          },
        );
        const filePayload = (await fileRes.json().catch(() => ({}))) as {
          ok?: boolean;
          message?: string;
        };
        if (!fileRes.ok || !filePayload.ok) {
          throw new Error(filePayload.message ?? `Could not attach ${file.name}.`);
        }
      }

      const submitRes = await fetch(
        `/api/budget/liquidations/${encodeURIComponent(created.id)}/submit`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ councilNote: note.trim() }),
        },
      );
      const submitted = (await submitRes.json().catch(() => ({}))) as {
        ok?: boolean;
        autoApproved?: boolean;
        message?: string;
      };
      if (!submitRes.ok || !submitted.ok) {
        throw new Error(submitted.message ?? "The report was saved but could not be turned in.");
      }

      portal.triggerRefresh();
      pushToast(
        submitted.autoApproved ? "Turned in · approved" : "Turned in",
        submitted.autoApproved
          ? "The USG office's own report is approved and counts as spent."
          : "USG can now approve or deny the report.",
        "success",
      );
      navigate(`/app/budget/liquidations/${encodeURIComponent(created.id)}${periodQuery}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Please try again.";
      setError(message);
      pushToast("Could not file liquidation", message, "error");
    } finally {
      setSaving(false);
    }
  };

  const backHref = `/app/budget?tab=liquidation${
    periodParam ? `&periodId=${encodeURIComponent(periodParam)}` : ""
  }`;

  if (!loading && !period) {
    return (
      <div className="mx-auto flex max-w-[560px] flex-col items-center gap-3 py-20 text-center">
        <Wallet className="h-8 w-8 text-[#A8822F]" />
        <h1 className="font-serif-title text-[24px] font-semibold text-[#0D2135]">
          No budget period is open
        </h1>
        <p className="text-[13px] text-[#4A6580]">
          USG has not opened a budget period yet. Once they do, you can file a liquidation here.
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

  const stepLabels = ["Details", "Expenses", "Receipts", "Review & turn in"];

  return (
    <div className="mx-auto flex max-w-[820px] flex-col gap-6 pb-10">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-[#4A6580]">
            Spend · New liquidation
          </p>
          <h1 className="font-serif-title text-[28px] font-semibold leading-[36px] text-[#0D2135]">
            File a liquidation
          </h1>
          <p className="mt-0.5 text-[13px] text-[#4A6580]">
            {councilName}
            {period ? ` · ${period.label}` : ""}
          </p>
        </div>
        <Link
          to={backHref}
          className="inline-flex items-center gap-1.5 self-start rounded-[8px] bg-[#F4F2EA] px-3 py-1.5 text-[12px] font-medium text-[#16324F] hover:bg-[#EAE7DC] sm:self-auto"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Spend
        </Link>
      </div>

      <ProgressSteps
        steps={stepLabels}
        currentStep={step}
        onSelectStep={(next) => {
          if (next < step) goToStep(next);
        }}
      />

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[10px] border border-[#A64545]/25 bg-[#FBEAEA] px-3.5 py-2.5 text-[11px] font-medium text-[#A64545]"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={submit} className="rounded-[16px] bg-white p-5 hairline-border">
        {step === 1 && (
          <div className="flex flex-col gap-4">
            <div>
              <h2 className="text-[14px] font-semibold text-[#0D2135]">Step 1: Details</h2>
              <p className="text-[11px] text-[#7D8EA1]">
                This is what USG sees in the grading queue.
              </p>
            </div>
            <div className="flex items-center gap-3 rounded-[12px] bg-[#F7EFD8] px-4 py-3 hairline-border">
              <ClipboardList className="h-4 w-4 shrink-0 text-[#A8822F]" />
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-[#0D2135]">Filing for {councilName}</p>
                <p className="text-[10px] text-[#7A5B15]">
                  After you turn this in, USG approves or denies it. An approval deducts the total
                  from the council's budget.
                </p>
              </div>
            </div>
            <label className="block text-[11px] font-semibold text-[#4A6580]">
              Title
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                className={inputClass}
                placeholder="November 2026 liquidation"
              />
            </label>
            <label className="block text-[11px] font-semibold text-[#4A6580]">
              What this covers
              <textarea
                rows={3}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                className={inputClass}
                placeholder="What was this spending for?"
              />
            </label>
            <div className="block text-[11px] font-semibold text-[#4A6580]">
              Budget period
              <p className="mt-1 rounded-[8px] bg-[#FAFAF7] px-3 py-2 text-[12px] font-normal text-[#0D2135] hairline-border">
                {period?.label ?? "No open period"}
              </p>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="flex flex-col gap-4">
            <div>
              <h2 className="text-[14px] font-semibold text-[#0D2135]">Step 2: Expenses</h2>
              <p className="text-[11px] text-[#7D8EA1]">
                Add one row per thing you spent on. The total updates automatically and is deducted
                from the council's budget once USG approves.
              </p>
            </div>
            <LiquidationItemsEditor items={draftItems} onChange={setDraftItems} disabled={saving} />
          </div>
        )}

        {step === 3 && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-[14px] font-semibold text-[#0D2135]">Step 3: Receipts</h2>
                <p className="text-[11px] text-[#7D8EA1]">
                  Attach receipts, ORs, or photos. At least one file is required to turn in.
                </p>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#16324F] hairline-border hover:bg-[#F4F2EA]">
                <Plus className="h-3.5 w-3.5" /> Add files
                <input
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(event) => {
                    const input = event.currentTarget;
                    void addFiles(input.files).finally(() => {
                      input.value = "";
                    });
                  }}
                />
              </label>
            </div>

            {files.length === 0 ? (
              <div className="rounded-[12px] border border-dashed border-[rgba(22,50,79,0.18)] bg-[#FAFAF7] px-4 py-10 text-center">
                <Paperclip className="mx-auto h-5 w-5 text-[#A8822F]" />
                <p className="mt-2 text-[12px] font-semibold text-[#0D2135]">No receipts yet</p>
                <p className="mt-0.5 text-[11px] text-[#7D8EA1]">
                  Add the files that prove this spending.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[rgba(22,50,79,0.06)] rounded-[12px] hairline-border bg-[#FCFCFA]">
                {files.map((file, index) => (
                  <li key={`${file.name}-${index}`} className="flex items-center justify-between gap-3 px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-[12px] font-semibold text-[#0D2135]">{file.name}</p>
                      <p className="text-[10px] text-[#7D8EA1]">{fileSize(file.size)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setFiles((current) => current.filter((_, i) => i !== index))}
                      className="rounded-[6px] p-1.5 text-[#A64545] hover:bg-[#FBEAEA]"
                      title="Remove file"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-[10px] text-[#7D8EA1]">
              {totalFiles} file{totalFiles === 1 ? "" : "s"} · 25 MB max each.
            </p>
          </div>
        )}

        {step === 4 && (
          <div className="flex flex-col gap-4">
            <div>
              <h2 className="text-[14px] font-semibold text-[#0D2135]">Step 4: Review &amp; turn in</h2>
              <p className="text-[11px] text-[#7D8EA1]">
                Turning in locks the expense list for grading.
              </p>
            </div>
            <dl className="grid grid-cols-1 gap-2 rounded-[12px] bg-[#FAFAF7] p-3.5 text-[12px] hairline-border sm:grid-cols-2">
              <div className="sm:col-span-2">
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1]">
                  Report
                </dt>
                <dd className="mt-0.5 font-semibold text-[#0D2135]">{title.trim() || "—"}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1]">
                  Council
                </dt>
                <dd className="mt-0.5 text-[#0D2135]">{councilName}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1]">
                  Total to liquidate
                </dt>
                <dd className="mt-0.5 font-semibold tabular-nums text-[#0D2135]">{money(total)}</dd>
              </div>
              {note.trim() && (
                <div className="sm:col-span-2">
                  <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1]">
                    Note
                  </dt>
                  <dd className="mt-0.5 whitespace-pre-line text-[#4A6580]">{note.trim()}</dd>
                </div>
              )}
              <div className="sm:col-span-2">
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1]">
                  Expenses ({payloadItems.length})
                </dt>
                <dd className="mt-1">
                  <ul className="divide-y divide-[rgba(22,50,79,0.06)]">
                    {draftItems
                      .filter((item) => item.label.trim())
                      .map((item) => (
                        <li
                          key={item.key}
                          className="flex items-center justify-between gap-3 py-1.5 text-[#0D2135]"
                        >
                          <span className="truncate">
                            {item.label.trim()}
                            <span className="text-[10px] text-[#7D8EA1]">
                              {" "}
                              · {Number(item.quantity) || 0} × {money(Number(item.unitCost) || 0)}
                            </span>
                          </span>
                          <span className="shrink-0 tabular-nums">
                            {money((Number(item.quantity) || 0) * (Number(item.unitCost) || 0))}
                          </span>
                        </li>
                      ))}
                  </ul>
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1]">
                  Receipts ({totalFiles})
                </dt>
                <dd className="mt-1">
                  <ul className="divide-y divide-[rgba(22,50,79,0.06)]">
                    {files.map((file, index) => (
                      <li key={`${file.name}-review-${index}`} className="flex items-center justify-between gap-3 py-1.5">
                        <span className="inline-flex min-w-0 items-center gap-1.5">
                          <FileText className="h-3.5 w-3.5 shrink-0 text-[#A8822F]" />
                          <span className="truncate text-[#0D2135]">{file.name}</span>
                        </span>
                        <span className="shrink-0 text-[10px] text-[#7D8EA1]">
                          {fileSize(file.size)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </dd>
              </div>
            </dl>
          </div>
        )}

        <div className="mt-4 flex flex-col-reverse items-stretch gap-2 border-t border-[rgba(22,50,79,0.08)] pt-3 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            onClick={() => (step === 1 ? navigate(backHref) : goToStep(step - 1))}
            className="inline-flex items-center justify-center gap-1.5 rounded-[8px] bg-white px-3 py-2 text-[11px] font-semibold text-[#4A6580] hairline-border hover:bg-[#F4F2EA]"
          >
            {step === 1 ? (
              "Cancel"
            ) : (
              <>
                <ChevronLeft className="h-3.5 w-3.5" /> Back
              </>
            )}
          </button>
          <button
            type="submit"
            disabled={saving}
            onClick={(event) => {
              if (step < 4) {
                event.preventDefault();
                goToStep(step + 1);
              }
            }}
            className="inline-flex items-center justify-center gap-1.5 rounded-[8px] bg-[#16324F] px-4 py-2 text-[11px] font-semibold text-white hover:bg-[#0D2135] disabled:opacity-50"
          >
            {step < 4 ? (
              "Continue"
            ) : saving ? (
              "Turning in…"
            ) : (
              <>
                <Send className="h-3.5 w-3.5" /> File &amp; turn in
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
