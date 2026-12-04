import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Send,
  ShieldAlert,
  Trash2,
  Upload,
} from "lucide-react";
import { useAuth, usePortal, useScope } from "../PortalContext";
import { DateSelects } from "../components/ui/DateSelects";
import { ProgressSteps } from "../components/ui/ProgressSteps";
import { uploadDocument } from "../upload";

const MAX_BYTES = 26214400;

type UnitOption = { unitId: string; unitName?: string; unitType?: string; campusName?: string };

type UpcomingEvent = { id: string; title: string; date?: string; eventDate?: string };

type SentReceipt = { count: number; targets: string[]; title: string };

const money = (n: number) =>
  `₱${Number(n || 0).toLocaleString("en-PH", { maximumFractionDigits: 2 })}`;

const sizeLabel = (bytes?: number) => `${Math.max(1, Math.round((bytes ?? 0) / 1024))} KB`;

/**
 * USG requests a liquidation report from one or more LSG councils.
 *
 * Mirrors the assignment-post flow on the Submissions page: USG posts a
 * requirement with a deadline and instructions, and the councils answer it.
 * The only difference is that everything here is scoped to liquidation.
 */
export const LiquidationRequestPage: React.FC = () => {
  const navigate = useNavigate();
  const { pushToast } = useAuth();
  const portal = usePortal();
  const { isUsg } = useScope();
  const [searchParams] = useSearchParams();
  const periodParam = searchParams.get("periodId") || "";

  const [step, setStep] = useState(1);
  const [periodId, setPeriodId] = useState(periodParam);
  const [periodLabel, setPeriodLabel] = useState("");
  const [units, setUnits] = useState<UnitOption[]>([]);
  const [events, setEvents] = useState<UpcomingEvent[]>([]);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [dueOn, setDueOn] = useState("");
  const [eventId, setEventId] = useState("");
  const [relatedEvent, setRelatedEvent] = useState("");
  const [linkedRef, setLinkedRef] = useState("");
  const [targetMode, setTargetMode] = useState<"all" | "selected">("all");
  const [selectedUnits, setSelectedUnits] = useState<string[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [sent, setSent] = useState<SentReceipt | null>(null);
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const query = periodParam ? `?periodId=${encodeURIComponent(periodParam)}` : "";
        const res = await fetch(`/api/budget/overview${query}`, { cache: "no-store" });
        const payload = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          period?: { id: string; label: string } | null;
          units?: UnitOption[];
        };
        if (cancelled || !res.ok || !payload.ok) return;
        setPeriodId(payload.period?.id ?? periodParam);
        setPeriodLabel(payload.period?.label ?? "");
        setUnits(
          (Array.isArray(payload.units) ? payload.units : []).filter(
            (unit) => unit.unitType !== "usg",
          ),
        );
      } catch {
        /* the page still works with the council directory as a fallback */
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [periodParam]);

  useEffect(() => {
    const run = async () => {
      try {
        const res = await fetch("/api/events", { cache: "no-store" });
        const payload = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          events?: UpcomingEvent[];
        };
        if (res.ok && payload.ok) setEvents(Array.isArray(payload.events) ? payload.events : []);
      } catch {
        setEvents([]);
      }
    };
    void run();
  }, []);
  /** Prefer the budget unit list; fall back to the council directory. */
  const targets = useMemo<UnitOption[]>(() => {
    if (units.length > 0) return units;
    return portal.councils
      .filter((council) => council.type !== "usg")
      .map((council) => ({
        unitId: council.id,
        unitName: council.campus || council.name,
        unitType: council.type,
      }));
  }, [units, portal.councils]);

  const targetUnitIds = useMemo(
    () => (targetMode === "all" ? targets.map((unit) => unit.unitId) : selectedUnits),
    [targetMode, targets, selectedUnits],
  );

  const addFiles = async (list: FileList | null) => {
    if (!list) return;
    const copies: File[] = [];
    for (const file of Array.from(list)) {
      if (file.size > MAX_BYTES) {
        pushToast("File too large", `${file.name} is over the 25 MB limit.`, "error");
        continue;
      }
      const buffer = await file.arrayBuffer();
      copies.push(new File([buffer], file.name, { type: file.type, lastModified: file.lastModified }));
    }
    if (copies.length > 0) setFiles((current) => [...current, ...copies]);
  };
  const goToStep = (next: number) => {
    if (next > 1) {
      if (title.trim().length < 4) {
        setError("Give the request a clear title (at least 4 characters).");
        setStep(1);
        return;
      }
      if (targetUnitIds.length === 0) {
        setError("Choose at least one LSG council that must file this report.");
        setStep(1);
        return;
      }
    }
    setError(null);
    setStep(next);
  };

  const targetsLabel = useMemo(() => {
    if (targetUnitIds.length === 0) return "No council selected";
    if (targetMode === "all") return `All ${targetUnitIds.length} LSG council${targetUnitIds.length === 1 ? "" : "s"}`;
    return targets
      .filter((unit) => selectedUnits.includes(unit.unitId))
      .map((unit) => unit.unitName ?? unit.campusName ?? "Council")
      .join(", ");
  }, [targetUnitIds, targetMode, targets, selectedUnits]);
  const send = async () => {
    if (!periodId) {
      setError("No budget period is open yet. Ask USG to create the pool first.");
      setStep(1);
      return;
    }
    if (title.trim().length < 4) {
      setError("Give the request a clear title (at least 4 characters).");
      setStep(1);
      return;
    }
    if (targetUnitIds.length === 0) {
      setError("Choose at least one LSG council that must file this report.");
      setStep(1);
      return;
    }
    setSaving(true);
    setError(null);
    const note = [description.trim(), relatedEvent.trim() ? `Related activity: ${relatedEvent.trim()}` : "", linkedRef.trim() ? `Linked resolution: ${linkedRef.trim()}` : ""]
      .filter(Boolean)
      .join("\n");
    const sentTo: string[] = [];
    const failed: string[] = [];
    for (const unitId of targetUnitIds) {
      const unitLabel =
        targets.find((unit) => unit.unitId === unitId)?.unitName ??
        targets.find((unit) => unit.unitId === unitId)?.campusName ??
        "Council";
      let liquidationId = "";
      try {
        const res = await fetch("/api/budget/liquidations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            periodId,
            unitId,
            title: title.trim(),
            note,
            amount: Number(amount || 0),
            dueOn: dueOn || null,
          }),
        });
        const payload = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          id?: string;
          message?: string;
        };
        if (!res.ok || !payload.ok || !payload.id) {
          throw new Error(payload.message ?? "Could not send the request.");
        }
        liquidationId = payload.id;
        sentTo.push(unitLabel);

        for (const file of files) {
          const doc = await uploadDocument(file, liquidationId, "liquidation");
          const fileRes = await fetch(
            `/api/budget/liquidations/${encodeURIComponent(liquidationId)}/files`,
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
      } catch (err) {
        failed.push(
          `${unitLabel} — ${err instanceof Error ? err.message : "could not send"}`,
        );
      }
    }

    if (sentTo.length === 0) {
      setError(
        failed.length > 1
          ? `Could not send to ${failed.length} councils: ${failed.join("; ")}`
          : failed[0] ?? "Could not send the request.",
      );
      setSaving(false);
      return;
    }

    portal.triggerRefresh();
    setSent({ count: sentTo.length, targets: sentTo, title: title.trim() });
    pushToast(
      failed.length === 0 ? "Request sent" : "Request sent with some councils skipped",
      `${sentTo.length} council${sentTo.length === 1 ? "" : "s"} can now file the report.`,
      failed.length === 0 ? "success" : "warning",
    );
    if (failed.length > 0) setError(`Skipped: ${failed.join("; ")}`);
    setSaving(false);
  };
  if (!isUsg) {
    return (
      <section className="rounded-[16px] bg-white p-8 text-center hairline-border">
        <ShieldAlert className="mx-auto h-8 w-8 text-[#C9A24B]" />
        <h3 className="mt-3 text-[14px] font-semibold text-[#0D2135]">USG access only</h3>
        <p className="mx-auto mt-1 max-w-[420px] text-[11px] text-[#7D8EA1]">
          Only the USG can request liquidation reports from councils.
        </p>
        <Link
          to="/app/budget"
          className="mt-4 inline-flex items-center gap-1.5 rounded-[8px] bg-white px-3 py-2 hairline-border text-[11px] font-semibold text-[#16324F] hover:bg-[#F4F2EA]"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Spend
        </Link>
      </section>
    );
  }

  const steps = ["Details", "Instructions & files", "Review & send"];

  return (
    <div className="max-w-[740px] mx-auto flex flex-col gap-5 pb-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold text-[#4A6580] uppercase tracking-wider mb-1">
            Legislative &amp; Fiscal Action · Liquidation
          </p>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">
            Request a liquidation report
          </h1>
          <p className="text-[13px] text-[#4A6580] mt-0.5">
            {periodLabel
              ? `Budget period: ${periodLabel}`
              : "Post a requirement and the chosen LSG councils answer it with their report."}
          </p>
        </div>
        <Link
          to={`/app/budget${periodId ? `?periodId=${encodeURIComponent(periodId)}` : ""}`}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#F4F2EA] text-[12px] font-medium text-[#16324F] hover:bg-[#EAE7DC] self-start sm:self-auto"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Spend
        </Link>
      </div>

      {sent && (
        <section className="rounded-[16px] border border-[#4F7A5A]/30 bg-[#EAF2EC] p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-[#4F7A5A]" />
              <div>
                <p className="text-[13px] font-semibold text-[#0D2135]">Request sent</p>
                <p className="text-[11px] text-[#4A6580]">
                  {sent.title} · sent to {sent.count} council{sent.count === 1 ? "" : "s"}
                </p>
                <p className="mt-1 text-[11px] text-[#4A6580]">
                  {sent.targets.slice(0, 4).join(", ")}
                  {sent.targets.length > 4 ? ` +${sent.targets.length - 4} more` : ""}
                </p>
                <p className="mt-1 text-[11px] text-[#4A6580]">
                  Track it in Spend: files → submitted → decision. It updates live on both sides.
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSent(null);
                  setTitle("");
                  setDescription("");
                  setAmount("");
                  setDueOn("");
                  setEventId("");
                  setRelatedEvent("");
                  setLinkedRef("");
                  setFiles([]);
                  setTargetMode("all");
                  setSelectedUnits([]);
                  setStep(1);
                  setError(null);
                }}
                className="rounded-[8px] bg-white px-3 py-1.5 hairline-border text-[11px] font-semibold text-[#16324F] hover:bg-[#FAFAF7]"
              >
                Request another
              </button>
              <Link
                to={`/app/budget${periodId ? `?periodId=${encodeURIComponent(periodId)}` : ""}`}
                className="rounded-[8px] bg-[#0D2135] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#16324F]"
              >
                Done
              </Link>
            </div>
          </div>
        </section>
      )}

      <section className="flex flex-col gap-4">
        <ProgressSteps steps={steps} currentStep={step} onSelectStep={(next) => goToStep(next)} />

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[10px] border border-[#A64545]/25 bg-[#FBEAEA] px-3.5 py-2.5 text-[11px] font-medium text-[#A64545]"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {!sent && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (step < 3) goToStep(step + 1);
            else void send();
          }}
          className="rounded-[16px] bg-white p-5 hairline-border"
        >
          {step === 1 && (
            <div className="flex flex-col gap-4">
              <div>
                <h3 className="text-[14px] font-semibold text-[#0D2135]">Step 1: Request details</h3>
                <p className="text-[11px] text-[#7D8EA1]">
                  {periodLabel
                    ? `Budget period: ${periodLabel}`
                    : "Tell the council what to liquidate and when you need it."}
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-[11px] font-semibold text-[#4A6580] sm:col-span-2">
                  Title
                  <input
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    placeholder="November 2026 liquidation"
                    className="mt-1 w-full rounded-[6px] bg-white px-2.5 py-1.5 text-[12px] font-normal hairline-border"
                  />
                </label>
                <label className="block text-[11px] font-semibold text-[#4A6580]">
                  Amount (₱)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                    placeholder="0.00"
                    className="mt-1 w-full rounded-[6px] bg-white px-2.5 py-1.5 text-[12px] font-normal hairline-border"
                  />
                </label>
                <div>
                  <p className="text-[11px] font-semibold text-[#4A6580]">Due on (optional)</p>
                  <DateSelects
                    label="Liquidation due date"
                    value={dueOn}
                    onChange={setDueOn}
                    className="mt-1"
                  />
                </div>
              </div>
              <div>
                <p className="text-[11px] font-semibold text-[#4A6580]">Who must file this report?</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setTargetMode("all")}
                    className={`rounded-[8px] px-3 py-1.5 text-[11px] font-semibold ${
                      targetMode === "all"
                        ? "bg-[#0D2135] text-white"
                        : "bg-white text-[#4A6580] hairline-border hover:bg-[#F4F2EA]"
                    }`}
                  >
                    All LSG councils ({targets.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTargetMode("selected")}
                    className={`rounded-[8px] px-3 py-1.5 text-[11px] font-semibold ${
                      targetMode === "selected"
                        ? "bg-[#0D2135] text-white"
                        : "bg-white text-[#4A6580] hairline-border hover:bg-[#F4F2EA]"
                    }`}
                  >
                    Choose councils
                  </button>
                </div>
                {targetMode === "selected" && (
                  <div className="mt-2 max-h-[220px] overflow-y-auto rounded-[8px] bg-[#FAFAF7] p-2 hairline-border">
                    {targets.length === 0 ? (
                      <p className="px-1 py-2 text-[11px] text-[#7D8EA1]">
                        No LSG councils found for this period.
                      </p>
                    ) : (
                      <ul className="divide-y divide-[rgba(22,50,79,0.06)]">
                        {targets.map((unit) => {
                          const checked = selectedUnits.includes(unit.unitId);
                          return (
                            <li key={unit.unitId}>
                              <label className="flex cursor-pointer items-center gap-2 px-1 py-2 text-[11px] text-[#0D2135]">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(event) =>
                                    setSelectedUnits((current) =>
                                      event.target.checked
                                        ? [...current, unit.unitId]
                                        : current.filter((id) => id !== unit.unitId),
                                    )
                                  }
                                  className="h-3.5 w-3.5"
                                />
                                <span className="truncate font-semibold">
                                  {unit.unitName ?? unit.campusName ?? "Council"}
                                </span>
                                {unit.campusName && unit.unitName && (
                                  <span className="truncate text-[10px] text-[#7D8EA1]">
                                    {unit.campusName}
                                  </span>
                                )}
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                )}
                <p className="mt-1 text-[10px] text-[#7D8EA1]">
                  {targetsLabel}
                </p>
              </div>
            </div>
          )}
          {step === 2 && (
            <div className="flex flex-col gap-4">
              <div>
                <h3 className="text-[14px] font-semibold text-[#0D2135]">
                  Step 2: Instructions & reference files
                </h3>
                <p className="text-[11px] text-[#7D8EA1]">
                  Optional: attach reference files or leave the upload to the council.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-[11px] font-semibold text-[#4A6580]">
                  Related activity (optional)
                  <select
                    value={eventId}
                    onChange={(event) => {
                      const id = event.target.value;
                      setEventId(id);
                      const found = events.find((item) => item.id === id);
                      setRelatedEvent(id ? found?.title ?? "" : "");
                    }}
                    className="mt-1 w-full rounded-[6px] bg-white px-2.5 py-1.5 text-[12px] font-normal hairline-border"
                  >
                    <option value="">Not linked to an event</option>
                    {events.map((event) => (
                      <option key={event.id} value={event.id}>
                        {event.title}
                        {event.date || event.eventDate ? ` · ${event.date ?? event.eventDate}` : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-[11px] font-semibold text-[#4A6580]">
                  Linked resolution (optional)
                  <input
                    value={linkedRef}
                    onChange={(event) => setLinkedRef(event.target.value)}
                    placeholder="Resolution No. 2026-014"
                    className="mt-1 w-full rounded-[6px] bg-white px-2.5 py-1.5 text-[12px] font-normal hairline-border"
                  />
                </label>
              </div>
              <label className="block text-[11px] font-semibold text-[#4A6580]">
                Instructions to the council (optional)
                <textarea
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  rows={3}
                  placeholder="Attach the ORs, receipts, and photos of the activity. Follow the prescribed template."
                  className="mt-1 w-full rounded-[6px] bg-white px-2.5 py-1.5 text-[12px] font-normal hairline-border"
                />
              </label>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <label
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-white px-3 py-2 text-[11px] font-semibold text-[#16324F] hairline-border hover:bg-[#F4F2EA] ${
                      saving ? "opacity-60" : ""
                    }`}
                  >
                    <Upload className="h-3.5 w-3.5" /> Add files
                    <input
                      type="file"
                      multiple
                      className="hidden"
                      onChange={async (event) => {
                        const input = event.currentTarget;
                        await addFiles(input.files);
                        input.value = "";
                      }}
                    />
                  </label>
                  <span className="text-[10px] text-[#7D8EA1]">Any format · 25 MB max per file</span>
                </div>
                {files.length === 0 ? (
                  <p className="mt-3 rounded-[8px] bg-[#FAFAF7] px-3 py-2.5 text-[11px] text-[#7D8EA1] hairline-border">
                    No files yet. The council can upload them after receiving the request.
                  </p>
                ) : (
                  <ul className="mt-2 divide-y divide-[rgba(22,50,79,0.06)]">
                    {files.map((file, index) => (
                      <li
                        key={`${file.name}-${index}`}
                        className="flex items-center justify-between gap-2 py-2"
                      >
                        <span className="min-w-0 truncate text-[11px] font-semibold text-[#16324F]">
                          {file.name}
                        </span>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="text-[10px] text-[#7D8EA1]">{sizeLabel(file.size)}</span>
                          <button
                            type="button"
                            onClick={() => setFiles((current) => current.filter((_, i) => i !== index))}
                            className="rounded-[6px] p-1 text-[#A64545] hover:bg-[#FBEAEA]"
                            title="Remove file"
                            aria-label={`Remove ${file.name}`}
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
          {step === 3 && (
            <div className="flex flex-col gap-4">
              <div>
                <h3 className="text-[14px] font-semibold text-[#0D2135]">Step 3: Review & send</h3>
                <p className="text-[11px] text-[#7D8EA1]">
                  The council sees this immediately and can start uploading files.
                </p>
              </div>
              <dl className="grid grid-cols-1 gap-2 rounded-[12px] bg-[#FAFAF7] p-3.5 text-[12px] hairline-border sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1]">
                    Councils ({targetUnitIds.length})
                  </dt>
                  <dd className="mt-0.5 font-semibold text-[#0D2135]">{targetsLabel}</dd>
                </div>
                <div>
                  <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1]">Amount</dt>
                  <dd className="mt-0.5 font-semibold tabular-nums text-[#0D2135]">
                    {money(Number(amount || 0))}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1]">Due on</dt>
                  <dd className="mt-0.5 font-semibold text-[#0D2135]">{dueOn || "Not set"}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1]">Title</dt>
                  <dd className="mt-0.5 font-semibold text-[#0D2135]">{title.trim() || "—"}</dd>
                </div>
                {relatedEvent.trim() && (
                  <div className="sm:col-span-2">
                    <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1]">
                      Related activity
                    </dt>
                    <dd className="mt-0.5 text-[#0D2135]">{relatedEvent.trim()}</dd>
                  </div>
                )}
                {linkedRef.trim() && (
                  <div className="sm:col-span-2">
                    <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1]">
                      Linked resolution
                    </dt>
                    <dd className="mt-0.5 text-[#0D2135]">{linkedRef.trim()}</dd>
                  </div>
                )}
                <div className="sm:col-span-2">
                  <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1]">
                    Files ({files.length})
                  </dt>
                  <dd className="mt-0.5 text-[#0D2135]">
                    {files.length === 0
                      ? "None — the council will upload them."
                      : files.map((file) => file.name).join(", ")}
                  </dd>
                </div>
                {description.trim() && (
                  <div className="sm:col-span-2">
                    <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#7D8EA1]">
                      Instructions
                    </dt>
                    <dd className="mt-0.5 whitespace-pre-line text-[#4A6580]">{description.trim()}</dd>
                  </div>
                )}
              </dl>
              <p className="text-[10px] text-[#7D8EA1]">
                After sending, each council gets its own report tracked live: files attached → submitted → decision.
              </p>
            </div>
          )}

          <div className="mt-4 flex flex-col-reverse items-stretch gap-2 border-t border-[rgba(22,50,79,0.08)] pt-3 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              onClick={() => (step === 1 ? navigate(-1) : goToStep(step - 1))}
              className="inline-flex items-center justify-center gap-1.5 rounded-[8px] bg-white px-3 py-2 text-[11px] font-semibold text-[#4A6580] hairline-border hover:bg-[#F4F2EA]"
            >
              {step === 1 ? "Cancel" : "Back"}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center gap-1.5 rounded-[8px] bg-[#E7D3A1] px-4 py-2 text-[11px] font-semibold text-[#0D2135] hover:bg-[#DFC484] disabled:opacity-50"
            >
              {step < 3 ? (
                "Continue"
              ) : saving ? (
                "Sending…"
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" />
                  Send request{targetUnitIds.length > 1 ? ` to ${targetUnitIds.length} councils` : ""}
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};

