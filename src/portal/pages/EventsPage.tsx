import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Ban,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  MapPin,
  Plus,
  Trash2,
  Users,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import { useAuth, usePortal, useScope } from "../PortalContext";
import { useRealtimeSignals } from "@/lib/realtime";
import { SummaryStrip } from "../components/ui/SummaryStrip";
import { DateSelects } from "../components/ui/DateSelects";
import { EventTracker } from "../components/events/EventTracker";
import {
  EventTrackerFull,
  eventDateKeys,
  eventIsMultiDay,
  eventIsOnCalendar as isOnCalendar,
  eventIsPending as isPendingClaim,
  eventStage,
  eventStageClass,
  eventStageText,
} from "../components/events/EventTracker";
import { Reveal } from "../../components/fx/Reveal";

type EventScope = "university" | "usg" | "unit_type" | "units" | "unit" | "org";

type EventItem = {
  id: string;
  title: string;
  description?: string | null;
  eventDate: string;
  endDate?: string | null;
  eventTime?: string | null;
  endTime?: string | null;
  dayTimes?: Array<{ date?: string | null; start?: string | null; end?: string | null }>;
  timezone?: string | null;
  venue?: string | null;
  scope?: EventScope | string;
  unitId?: string | null;
  status?: string;
  honorStatus?: string;
  honorReason?: string | null;
  source?: "usg" | "lsg" | string;
  files?: Array<{ id: string; name: string; url?: string; mimeType?: string; sizeBytes?: number }>;
  scopes?: Array<{ unitType?: string | null; unitId?: string | null }>;
  assignees?: Array<{ accountId: string; displayName: string }>;
  claimNote?: string | null;
  decisionNote?: string | null;
  cancelledAt?: string | null;
  createdAt?: string;
  createdBy?: string;
  canDecide?: boolean;
  canEdit?: boolean;
};

type Tab = "events" | "calendar";

type BudgetLine = { label: string; quantity: string; unitCost: string };

type LinkedBudget = {
  id: string;
  title?: string;
  status?: string;
  requestedTotal?: number;
  approvedTotal?: number | null;
  decisionRemark?: string | null;
  items?: Array<{ label?: string; subtotal?: number | string }>;
};

function php(value: number): string {
  return `₱${value.toLocaleString("en-PH", { maximumFractionDigits: 2 })}`;
}

function dateOnly(value?: string | null): Date | null {
  if (!value) return null;
  const [y, m, d] = value.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

function formatDate(value?: string | null): string {
  const date = dateOnly(value);
  if (!date) return "No date";
  return date.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
}

function formatTime(value?: string | null): string {
  if (!value) return "";
  const [h, m] = value.split(":").map(Number);
  if (Number.isNaN(h)) return value;
  const suffix = h >= 12 ? "PM" : "AM";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m || 0).padStart(2, "0")} ${suffix}`;
}

function eventDateLabel(event: EventItem): string {
  const start = event.eventDate;
  if (!start) return "No date";
  const end = event.endDate || start;
  if (end.slice(0, 10) === start.slice(0, 10)) return formatDate(start);
  return `${formatDate(start)} – ${formatDate(end)}`;
}

/** Default start/end times may sit on the event row or on the first day row. */
function eventTimeLabel(event: EventItem): string {
  const firstDay = event.dayTimes?.[0];
  const start = event.eventTime || firstDay?.start || null;
  const end = event.endTime || firstDay?.end || null;
  if (start && end) return `${formatTime(start)} – ${formatTime(end)}`;
  if (start) return formatTime(start);
  return "";
}

function daySchedule(
  event: EventItem,
): Array<{ date: string; start?: string | null; end?: string | null; custom: boolean }> {
  const keys = eventDateKeys(event);
  if (!event.dayTimes?.length) {
    return keys.map((date) => ({
      date,
      start: event.eventTime,
      end: event.endTime,
      custom: false,
    }));
  }
  const byDate = new Map(
    event.dayTimes
      .filter((entry) => entry.date)
      .map((entry) => [String(entry.date).slice(0, 10), entry]),
  );
  return keys.map((date) => {
    const entry = byDate.get(date);
    return {
      date,
      start: entry?.start ?? event.eventTime,
      end: entry?.end ?? event.endTime,
      custom: Boolean(entry),
    };
  });
}

function monthLabel(year: number, month: number): string {
  return new Date(year, month, 1).toLocaleDateString("en-PH", { month: "long", year: "numeric" });
}

function eventTone(event: EventItem): { label: string; className: string } {
  return {
    label: eventStageText(event),
    className: eventStageClass(eventStage(event)),
  };
}

function scopeLabel(
  event: EventItem,
  councils: Array<{ id: string; shortName: string; type?: string }>,
): string {
  const scope = (event.scope || "").toLowerCase();
  if (scope === "university" || scope === "org") return "University-wide";
  if (scope === "usg") return "USG office only";
  if (scope === "unit_type") {
    const types = (event.scopes || []).map((s) => s.unitType).filter(Boolean);
    return types.length ? `${types.join(", ")} councils` : "Council type";
  }
  if (scope === "units") {
    const units = (event.scopes || [])
      .map((s) => councils.find((c) => c.id === s.unitId))
      .filter((unit): unit is { id: string; shortName: string; type?: string } => Boolean(unit));
    if (units.length > 0 && units.every((unit) => unit.type === "usg")) return "USG office only";
    const names = units.map((unit) => unit.shortName);
    return names.length ? names.join(", ") : "Selected units";
  }
  if (scope === "unit") {
    const unit = councils.find((c) => c.id === event.unitId);
    if (unit?.type === "usg") return "USG office only";
    return unit?.shortName || "Council event";
  }
  return "Event";
}

export const EventsPage: React.FC = () => {
  const { pushToast } = useAuth();
  const portal = usePortal();
  const { isUsg, councils, effectiveCouncilId } = useScope();

  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>("events");
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [selected, setSelected] = useState<EventItem | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    title: "",
    description: "",
    eventDate: new Date().toISOString().slice(0, 10),
    eventEndDate: "",
    eventTime: "09:00",
    eventEndTime: "10:00",
    timeMode: "same" as "same" | "custom",
    customTimes: {} as Record<string, { start: string; end: string }>,
    venue: "",
    scope: "university" as EventScope,
    unitIds: [] as string[],
    unitTypes: [] as string[],
  });

  const [decision, setDecision] = useState<{ event: EventItem; kind: "approve" | "deny" } | null>(null);
  const [decisionNote, setDecisionNote] = useState("");

  const [cancelTarget, setCancelTarget] = useState<EventItem | null>(null);
  const [cancelReason, setCancelReason] = useState("");

  const [deleteTarget, setDeleteTarget] = useState<EventItem | null>(null);

  const [budgetTarget, setBudgetTarget] = useState<EventItem | null>(null);
  const [budgetTitle, setBudgetTitle] = useState("");
  const [budgetJustification, setBudgetJustification] = useState("");
  const [budgetLines, setBudgetLines] = useState<BudgetLine[]>([{ label: "", quantity: "1", unitCost: "" }]);
  const [linkedBudget, setLinkedBudget] = useState<LinkedBudget | null>(null);
  const [budgetLoading, setBudgetLoading] = useState(false);
  const [budgetError, setBudgetError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/events", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "Could not load events.");
      const raw = Array.isArray(data.events) ? data.events : [];
      // The RPC returns `eventEndDate`/`eventEndTime`; the client reads `endDate`/`endTime`
      // (used by eventDateKeys to expand multi-day events across every calendar day).
      setEvents(
        raw.map((e: Record<string, unknown>) => ({
          ...e,
          endDate: e.eventEndDate == null ? null : String(e.eventEndDate),
          endTime: e.eventEndTime == null ? null : String(e.eventEndTime),
        })) as EventItem[],
      );
    } catch (error) {
      pushToast("Events unavailable", error instanceof Error ? error.message : "Try again.", "error");
      setEvents([]);
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void load();
  }, [load, portal.pollTick]);

  // Live tracker: the database broadcasts `event` whenever a post, decision,
  // cancel, or scope change lands, so both sides refresh without a reload.
  useRealtimeSignals(portal.user?.id ?? null, ["event"], () => {
    void load();
  });

  const active = useMemo(
    () => events.filter((event) => !event.cancelledAt && event.status !== "cancelled"),
    [events],
  );
  const pending = useMemo(
    () =>
      active.filter((event) => {
        if (!isPendingClaim(event)) return false;
        if (isUsg) return event.source !== "usg";
        return event.unitId === effectiveCouncilId || event.createdBy === portal.user.id;
      }),
    [active, isUsg, effectiveCouncilId, portal.user.id],
  );
  const cancelled = useMemo(
    () => events.filter((event) => event.cancelledAt || event.status === "cancelled"),
    [events],
  );
  const onCalendar = useMemo(() => active.filter(isOnCalendar), [active]);

  // The feed mirrors the submission list: waiting requests first, then posts
  // already on the calendar, then decided/denied/cancelled history.
  const feed = useMemo(() => {
    const reviewIds = new Set(pending.map((event) => event.id));
    const rank = (event: EventItem): number => {
      if (reviewIds.has(event.id)) return 0;
      const stage = eventStage(event);
      if (stage === "on_calendar") return 1;
      if (stage === "pending") return 2;
      if (stage === "denied") return 3;
      return 4;
    };
    return [...events].sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (a.eventDate || "").localeCompare(b.eventDate || "") ||
        String(b.createdAt || "").localeCompare(String(a.createdAt || "")),
    );
  }, [events, pending]);

  const lsgCouncils = councils.filter((council) => council.type === "lsg");
  const usgCouncils = councils.filter((council) => council.type === "usg");

  const formDays = eventDateKeys({
    eventDate: form.eventDate,
    endDate: form.eventEndDate || form.eventDate,
  });
  const formMultiDay = formDays.length > 1;

  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const upcoming = useMemo(
    () =>
      onCalendar
        .filter((event) => eventDateKeys(event).some((key) => key >= todayKey))
        .sort((a, b) => (a.eventDate || "").localeCompare(b.eventDate || ""))
        .slice(0, 6),
    [onCalendar, todayKey],
  );
  const thisMonth = useMemo(
    () =>
      onCalendar.filter((event) => {
        const date = dateOnly(event.eventDate);
        return date && date.getFullYear() === cursor.year && date.getMonth() === cursor.month;
      }),
    [onCalendar, cursor],
  );

  const cells = useMemo(() => {
    const first = new Date(cursor.year, cursor.month, 1);
    const start = first.getDay();
    const days = new Date(cursor.year, cursor.month + 1, 0).getDate();
    const list: Array<{ day: number | null; key: string }> = [];
    for (let i = 0; i < start; i += 1) list.push({ day: null, key: `pad-${i}` });
    for (let day = 1; day <= days; day += 1) {
      list.push({
        day,
        key: `${cursor.year}-${String(cursor.month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
      });
    }
    return list;
  }, [cursor]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, EventItem[]>();
    for (const event of onCalendar) {
      // A multi-day event belongs on every day it covers.
      for (const key of eventDateKeys(event)) {
        map.set(key, [...(map.get(key) || []), event]);
      }
    }
    return map;
  }, [onCalendar]);

  const shiftMonth = (delta: number) => {
    setCursor((current) => {
      const date = new Date(current.year, current.month + delta, 1);
      return { year: date.getFullYear(), month: date.getMonth() };
    });
  };

  const submitCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (form.title.trim().length < 3) {
      pushToast("Missing title", "Give the event a name of at least 3 characters.", "error");
      return;
    }
    if (!form.eventDate) {
      pushToast("Missing date", "Pick the event date.", "error");
      return;
    }
    if (form.eventEndDate && form.eventEndDate < form.eventDate) {
      pushToast("Check the dates", "The end date cannot be before the start date.", "error");
      return;
    }
    if (
      !formMultiDay &&
      form.eventTime &&
      form.eventEndTime &&
      form.eventEndTime <= form.eventTime
    ) {
      pushToast("Check the times", "The end time must be after the start time.", "error");
      return;
    }
    const customDayTimes =
      formMultiDay && form.timeMode === "custom"
        ? formDays.map((date) => {
            const slot = form.customTimes[date];
            return {
              date,
              start: slot?.start || form.eventTime,
              end: slot?.end || form.eventEndTime || null,
            };
          })
        : [];
    const invalidDay = customDayTimes.find(
      (slot) => slot.start && slot.end && slot.end <= slot.start,
    );
    if (invalidDay) {
      pushToast(
        "Check the daily times",
        `${formatDate(invalidDay.date)} ends before it starts.`,
        "error",
      );
      return;
    }
    const audience = isUsg ? form.scope : "unit";
    const unitIds = !isUsg
      ? [effectiveCouncilId]
      : audience === "usg"
        ? usgCouncils.map((council) => council.id)
        : audience === "unit"
          ? form.unitIds.slice(0, 1)
          : audience === "units"
            ? form.unitIds
            : [];
    if (isUsg && (audience === "units" || audience === "unit" || audience === "usg") && unitIds.length === 0) {
      pushToast("Choose an audience", "Pick at least one LSG or USG unit for this event.", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: form.title.trim(),
          description: form.description.trim(),
          eventDate: form.eventDate,
          eventEndDate: form.eventEndDate || null,
          eventTime: form.eventTime || null,
          eventEndTime: form.eventEndTime || null,
          dayTimes: customDayTimes,
          venue: form.venue.trim(),
          // "USG office only" is the same scoped event as a selected-unit post,
          // just restricted to the USG units. LSG never matches that scope.
          scope: audience === "usg" ? "units" : audience,
          unitIds,
          unitTypes: isUsg && audience === "unit_type" ? form.unitTypes : [],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.message || "Could not create the event.");
      setCreateOpen(false);
      setForm((current) => ({ ...current, title: "", description: "", venue: "" }));
      pushToast(
        isUsg ? "Event added to calendar" : "Event submitted for approval",
        isUsg ? form.title.trim() : "The USG office will review your event.",
        "success",
      );
      await load();
    } catch (error) {
      pushToast("Create failed", error instanceof Error ? error.message : "Try again.", "error");
    } finally {
      setSaving(false);
    }
  };

  const submitDecision = async () => {
    if (!decision) return;
    if (decision.kind === "deny" && decisionNote.trim().length < 3) {
      pushToast("Reason required", "Write why the event is denied.", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/events/${encodeURIComponent(decision.event.id)}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision: decision.kind === "approve" ? "honored" : "not_honored",
          note: decisionNote.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.message || "Could not save the decision.");
      pushToast(
        decision.kind === "approve" ? "Event approved" : "Event denied",
        decision.kind === "approve" ? "It is now on the calendar." : "The council was notified with your reason.",
        "success",
      );
      setDecision(null);
      setDecisionNote("");
      setSelected(null);
      await load();
    } catch (error) {
      pushToast("Decision failed", error instanceof Error ? error.message : "Try again.", "error");
    } finally {
      setSaving(false);
    }
  };

  const submitCancel = async () => {
    if (!cancelTarget) return;
    if (cancelReason.trim().length < 3) {
      pushToast("Reason required", "Write a short reason for cancelling.", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/events/${encodeURIComponent(cancelTarget.id)}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: cancelReason.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.message || "Could not cancel the event.");
      pushToast("Event cancelled", "Everyone who could see it was notified.", "success");
      setCancelTarget(null);
      setCancelReason("");
      setSelected(null);
      await load();
    } catch (error) {
      pushToast("Cancel failed", error instanceof Error ? error.message : "Try again.", "error");
    } finally {
      setSaving(false);
    }
  };

  const submitDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/events/${encodeURIComponent(deleteTarget.id)}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.message || "Could not delete the event.");
      pushToast("Event deleted", "The event was removed.", "success");
      setDeleteTarget(null);
      setSelected(null);
      await load();
    } catch (error) {
      pushToast("Delete failed", error instanceof Error ? error.message : "Try again.", "error");
    } finally {
      setSaving(false);
    }
  };

  /** Show an existing event-linked request before offering a second one. */
  const openBudget = async (event: EventItem) => {
    setBudgetTarget(event);
    setBudgetTitle(`Budget for ${event.title}`);
    setBudgetJustification("");
    setBudgetLines([{ label: "", quantity: "1", unitCost: "" }]);
    setLinkedBudget(null);
    setBudgetError(null);
    setBudgetLoading(true);
    try {
      const res = await fetch(`/api/events/${encodeURIComponent(event.id)}/budget`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.message || "Could not load the linked budget.");
      setLinkedBudget(data.request ?? null);
    } catch (error) {
      setBudgetError(error instanceof Error ? error.message : "Try again.");
    } finally {
      setBudgetLoading(false);
    }
  };

  const submitBudget = async () => {
    if (!budgetTarget) return;
    setBudgetError(null);
    const items = budgetLines
      .map((line) => ({
        label: line.label.trim(),
        quantity: Number(line.quantity),
        unitCost: Number(line.unitCost),
      }))
      .filter((line) => line.label && line.quantity > 0);
    if (items.length === 0) {
      pushToast("No budget lines", "Add at least one line with a name and quantity.", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/events/${encodeURIComponent(budgetTarget.id)}/budget`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: budgetTitle.trim() || `Budget for ${budgetTarget.title}`,
          justification: budgetJustification.trim(),
          items,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.message || "Could not file the budget.");
      pushToast("Budget filed", `${php(Number(data.requestedTotal || 0))} is waiting for USG review.`, "success");
      setBudgetTarget(null);
      setLinkedBudget(null);
      setBudgetLines([{ label: "", quantity: "1", unitCost: "" }]);
      setBudgetTitle("");
      setBudgetJustification("");
      await load();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Try again.";
      setBudgetError(message);
      pushToast("Budget failed", message, "error");
    } finally {
      setSaving(false);
    }
  };

  const budgetTotal = budgetLines.reduce(
    (sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.unitCost) || 0),
    0,
  );

  // Match the RPC guards: cancel_event allows USG, the creator, or a member of
  // the event's unit; submit_event_budget needs an LSG unit that owns the event.
  const canCancel = (event: EventItem) =>
    !event.cancelledAt &&
    event.status !== "cancelled" &&
    (isUsg || event.canEdit === true || event.createdBy === portal.user.id ||
      Boolean(event.unitId && event.unitId === effectiveCouncilId));

  const canDelete = (event: EventItem) =>
    isUsg || event.createdBy === portal.user.id;

  const canRequestBudget = (event: EventItem) =>
    !event.cancelledAt &&
    event.status !== "cancelled" &&
    event.status !== "rejected" &&
    event.honorStatus !== "not_honored" &&
    (isUsg || Boolean(event.unitId && event.unitId === effectiveCouncilId));

  const budgetLocked = Boolean(
    linkedBudget && !["rejected", "declined"].includes((linkedBudget.status ?? "").toLowerCase()),
  );

  return (
    <div className="flex flex-col gap-5">
      <Reveal className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">Events</h1>
          <p className="text-[13px] text-[#4A6580] mt-1">
            {isUsg
              ? "Post events for the whole university, certain LSG or USG units, or one unit. Your posts skip approval and land on the calendar."
              : "See the events shared with your council and request your own. Each request waits for USG, and you can follow it here live."}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-[8px] bg-[#16324F] hover:bg-[#0D2135] text-white text-[13px] font-semibold cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          {isUsg ? "Post event" : "Request event"}
        </button>
      </Reveal>

      <Reveal delay={0.08}>
      <SummaryStrip
        items={[
          { label: "On calendar", value: onCalendar.length, sublabel: "Approved activities", accent: "success" },
          { label: "Awaiting USG", value: pending.length, sublabel: "Council claims", accent: pending.length ? "brass" : "default" },
          { label: "This month", value: thisMonth.length, sublabel: monthLabel(cursor.year, cursor.month), accent: "default" },
          { label: "Cancelled", value: cancelled.length, sublabel: "Archived with reason", accent: "danger" },
        ]}
      />
      </Reveal>

      <div className="flex items-center gap-1 border-b border-[rgba(22,50,79,0.1)]">
        {[
          {
            key: "events" as Tab,
            label: isUsg
              ? `Review events${pending.length ? ` (${pending.length})` : ""}`
              : "View & request",
          },
          { key: "calendar" as Tab, label: "Calendar" },
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            className={`px-3.5 py-2 text-[12px] font-semibold border-b-2 -mb-px cursor-pointer ${
              tab === item.key
                ? "border-[#16324F] text-[#0D2135]"
                : "border-transparent text-[#7D8EA1] hover:text-[#16324F]"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "events" && (
        <div className="flex flex-col gap-4">
          <section data-tour="events-proposals" className="bg-white rounded-[16px] hairline-border overflow-hidden">
            <div className="px-5 py-3.5 hairline-b flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold text-[#0D2135]">
                  {isUsg ? "Event requests and posts" : "Events for your council"}
                </h2>
                <p className="text-[12px] text-[#4A6580] mt-0.5">
                  {isUsg
                    ? "Council requests wait for your decision. Your own posts are already on the calendar."
                    : "USG posts appear here too. Your requests stay listed with a live tracker until USG decides."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void load()}
                className="inline-flex items-center gap-1.5 rounded-[8px] bg-white px-3 py-2 hairline-border text-[12px] font-semibold text-[#4A6580] hover:bg-[#F4F2EA] cursor-pointer"
              >
                <Clock className="h-3.5 w-3.5" /> Refresh
              </button>
            </div>
            <div className="divide-y divide-[rgba(22,50,79,0.08)]">
              {loading && events.length === 0 && (
                <p className="px-5 py-10 text-center text-[12px] text-[#7D8EA1]">Loading events…</p>
              )}
              {!loading && feed.length === 0 && (
                <div className="px-5 py-10 text-center">
                  <CalendarIcon className="mx-auto h-8 w-8 text-[#C9A24B]" />
                  <h3 className="mt-3 text-[14px] font-semibold text-[#0D2135]">No events yet</h3>
                  <p className="mx-auto mt-1 max-w-[420px] text-[11px] text-[#7D8EA1]">
                    {isUsg
                      ? "Post an event and choose who should see it. It lands on the calendar right away."
                      : "Request an event for your council. USG reviews it and you can follow the decision here."}
                  </p>
                </div>
              )}
              {feed.map((event) => {
                const tone = eventTone(event);
                const needsReview = pending.some((item) => item.id === event.id);
                return (
                  <div
                    key={event.id}
                    className="px-5 py-4 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSelected(event)}
                          className="text-left text-[13px] font-semibold text-[#0D2135] hover:underline cursor-pointer"
                        >
                          {event.title}
                        </button>
                        <span className="rounded-full bg-[#F4F2EA] px-2 py-0.5 text-[10px] font-semibold text-[#4A6580]">
                          {event.source === "usg" ? "USG post" : "Council request"}
                        </span>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${tone.className}`}>
                          {tone.label}
                        </span>
                        {needsReview && (
                          <span className="rounded-full bg-[#FBF3DE] px-2 py-0.5 text-[10px] font-semibold text-[#A8822F]">
                            Needs your decision
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-[#4A6580]">
                        {eventDateLabel(event)}
                        {eventTimeLabel(event) ? ` · ${eventTimeLabel(event)}` : ""}
                        {event.venue ? ` · ${event.venue}` : ""}
                        {` · ${scopeLabel(event, councils)}`}
                      </p>
                      {event.claimNote && (
                        <p className="mt-1 text-[11px] italic text-[#4A6580]">“{event.claimNote}”</p>
                      )}
                      <EventTracker event={event} className="mt-2" />
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelected(event)}
                        className="rounded-[8px] bg-white px-3 py-1.5 hairline-border text-[11px] font-semibold text-[#4A6580] hover:bg-[#F4F2EA] cursor-pointer"
                      >
                        Details
                      </button>
                      {event.canDecide && (
                        <>
                          <button
                            type="button"
                            onClick={() => { setDecision({ event, kind: "approve" }); setDecisionNote(""); }}
                            className="inline-flex items-center gap-1 rounded-[8px] bg-[#4F7A5A] px-3 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => { setDecision({ event, kind: "deny" }); setDecisionNote(""); }}
                            className="inline-flex items-center gap-1 rounded-[8px] bg-[#A64545] px-3 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" /> Deny
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {tab === "calendar" && (
        <div className="grid grid-cols-1 xl:grid-cols-[1fr_300px] gap-4">
          <section data-tour="events-calendar" className="bg-white rounded-[16px] hairline-border overflow-hidden">
            <div className="px-4 py-3 hairline-b flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CalendarIcon className="w-4 h-4 text-[#A8822F]" />
                <h2 className="text-[14px] font-semibold text-[#0D2135]">{monthLabel(cursor.year, cursor.month)}</h2>
              </div>
              <div className="flex items-center gap-1">
                <button type="button" onClick={() => shiftMonth(-1)} aria-label="Previous month" className="p-1.5 rounded-[6px] hover:bg-[#F4F2EA] cursor-pointer">
                  <ChevronLeft className="w-4 h-4 text-[#4A6580]" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const now = new Date();
                    setCursor({ year: now.getFullYear(), month: now.getMonth() });
                  }}
                  className="px-2 py-1 rounded-[6px] text-[11px] font-semibold text-[#4A6580] hover:bg-[#F4F2EA] cursor-pointer"
                >
                  Today
                </button>
                <button type="button" onClick={() => shiftMonth(1)} aria-label="Next month" className="p-1.5 rounded-[6px] hover:bg-[#F4F2EA] cursor-pointer">
                  <ChevronRight className="w-4 h-4 text-[#4A6580]" />
                </button>
              </div>
            </div>
            <div className="grid grid-cols-7 px-3 pt-2">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
                <div key={day} className="px-1 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#7D8EA1] text-center">
                  {day}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1 p-3 pt-1">
              {cells.map((cell) => {
                const dayEvents = cell.day ? eventsByDay.get(cell.key) || [] : [];
                const isToday = cell.key === todayKey;
                return (
                  <div
                    key={cell.key}
                    className={`min-h-[76px] rounded-[8px] border p-1.5 ${
                      cell.day
                        ? isToday
                          ? "border-[#C9A24B] bg-[#FBF7EC]"
                          : "border-[rgba(22,50,79,0.08)] bg-[#FCFCFA]"
                        : "border-transparent"
                    }`}
                  >
                    {cell.day && (
                      <>
                        <span className={`text-[11px] font-semibold ${isToday ? "text-[#A8822F]" : "text-[#4A6580]"}`}>
                          {cell.day}
                        </span>
                        <div className="mt-1 space-y-1">
                          {dayEvents.slice(0, 2).map((event) => (
                            <button
                              key={event.id}
                              type="button"
                              onClick={() => setSelected(event)}
                              title={event.title}
                              className="w-full text-left px-1.5 py-1 rounded-[5px] bg-[#16324F]/8 hover:bg-[#16324F]/15 text-[10px] font-medium text-[#16324F] truncate cursor-pointer"
                            >
                              {event.title}
                            </button>
                          ))}
                          {dayEvents.length > 2 && (
                            <button
                              type="button"
                              onClick={() => setSelected(dayEvents[2])}
                              className="text-[10px] text-[#7D8EA1] hover:underline cursor-pointer"
                            >
                              +{dayEvents.length - 2} more
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          <div className="flex flex-col gap-4">
            <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
              <div className="px-4 py-3 hairline-b flex items-center justify-between">
                <h2 className="text-[13px] font-semibold text-[#0D2135]">Upcoming</h2>
                <span className="text-[11px] text-[#7D8EA1]">{upcoming.length}</span>
              </div>
              <div className="divide-y divide-[rgba(22,50,79,0.08)]">
                {upcoming.length === 0 && (
                  <p className="px-4 py-6 text-[12px] text-[#7D8EA1] text-center">No upcoming events yet.</p>
                )}
                {upcoming.map((event) => (
                  <button
                    key={event.id}
                    type="button"
                    onClick={() => setSelected(event)}
                    className="w-full text-left px-4 py-3 hover:bg-[#FAFAF7] cursor-pointer"
                  >
                    <p className="text-[12px] font-semibold text-[#0D2135] truncate">{event.title}</p>
                    <p className="text-[11px] text-[#4A6580] mt-0.5">
                      {eventDateLabel(event)}
                      {eventTimeLabel(event) ? ` · ${eventTimeLabel(event)}` : ""}
                    </p>
                    <p className="text-[10px] text-[#7D8EA1] mt-0.5 truncate">
                      {event.venue || scopeLabel(event, councils)}
                    </p>
                  </button>
                ))}
              </div>
            </section>

            {isUsg && pending.length > 0 && (
              <section className="bg-[#F7EFD8] rounded-[16px] hairline-border p-4">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-[#A8822F]" />
                  <h2 className="text-[13px] font-semibold text-[#0D2135]">Waiting for your decision</h2>
                </div>
                <p className="text-[11px] text-[#4A6580] mt-1">
                  {pending.length} council event{pending.length === 1 ? "" : "s"} not yet on the calendar.
                </p>
                <button
                  type="button"
                  onClick={() => setTab("events")}
                  className="mt-2 text-[11px] font-semibold text-[#A8822F] hover:underline cursor-pointer"
                >
                  Review requests
                </button>
              </section>
            )}
          </div>
        </div>
      )}

      {/* Event detail */}
      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D2135]/40 p-4">
          <div className="w-full max-w-[520px] bg-white rounded-[16px] hairline-border max-h-[90vh] overflow-y-auto">
            <div className="px-5 py-4 hairline-b flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-[16px] font-semibold text-[#0D2135]">{selected.title}</h2>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${eventTone(selected).className}`}>
                    {eventTone(selected).label}
                  </span>
                </div>
                <p className="text-[11px] text-[#7D8EA1] mt-1">{scopeLabel(selected, councils)}</p>
              </div>
              <button type="button" onClick={() => setSelected(null)} aria-label="Close" className="p-1 rounded hover:bg-[#F4F2EA] cursor-pointer">
                <X className="w-4 h-4 text-[#4A6580]" />
              </button>
            </div>
            <div className="px-5 py-4 space-y-3">
              <EventTrackerFull event={selected} />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex items-start gap-2">
                  <CalendarIcon className="w-4 h-4 text-[#A8822F] mt-0.5" />
                  <div>
                    <p className="text-[11px] text-[#7D8EA1] uppercase font-semibold">Date</p>
                    <p className="text-[12px] text-[#0D2135]">{eventDateLabel(selected)}</p>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <Clock className="w-4 h-4 text-[#A8822F] mt-0.5" />
                  <div>
                    <p className="text-[11px] text-[#7D8EA1] uppercase font-semibold">Time</p>
                    <p className="text-[12px] text-[#0D2135]">
                      {eventTimeLabel(selected) || "All day"}
                      {eventIsMultiDay(selected) && !selected.dayTimes?.length
                        ? " each day"
                        : ""}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <MapPin className="w-4 h-4 text-[#A8822F] mt-0.5" />
                  <div>
                    <p className="text-[11px] text-[#7D8EA1] uppercase font-semibold">Venue</p>
                    <p className="text-[12px] text-[#0D2135]">{selected.venue || "To be announced"}</p>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <Users className="w-4 h-4 text-[#A8822F] mt-0.5" />
                  <div>
                    <p className="text-[11px] text-[#7D8EA1] uppercase font-semibold">Audience</p>
                    <p className="text-[12px] text-[#0D2135]">{scopeLabel(selected, councils)}</p>
                  </div>
                </div>
              </div>

              {selected.description && (
                <p className="text-[12px] text-[#4A6580] leading-relaxed">{selected.description}</p>
              )}

              {eventIsMultiDay(selected) && (
                <div className="rounded-[10px] bg-[#FAFAF7] hairline-border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] uppercase font-semibold text-[#7D8EA1]">Daily schedule</p>
                    {!selected.dayTimes?.length && (
                      <span className="text-[10px] text-[#7D8EA1]">Same time each day</span>
                    )}
                  </div>
                  <div className="mt-1.5 space-y-1">
                    {daySchedule(selected).map((day) => (
                      <div
                        key={day.date}
                        className="flex items-center justify-between gap-3 text-[12px] text-[#0D2135]"
                      >
                        <span>{formatDate(day.date)}</span>
                        <span className="text-[#4A6580]">
                          {day.start
                            ? `${formatTime(day.start)}${day.end ? ` – ${formatTime(day.end)}` : ""}`
                            : "All day"}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {selected.honorReason && (
                <div className="bg-[#FBEAEA] rounded-[10px] p-3">
                  <p className="text-[11px] font-semibold text-[#A64545]">Denial reason</p>
                  <p className="text-[12px] text-[#A64545] mt-0.5">{selected.honorReason}</p>
                </div>
              )}

              {selected.decisionNote && selected.cancelledAt && (
                <div className="bg-[#FBEAEA] rounded-[10px] p-3">
                  <p className="text-[11px] font-semibold text-[#A64545]">Cancellation reason</p>
                  <p className="text-[12px] text-[#A64545] mt-0.5">{selected.decisionNote}</p>
                </div>
              )}

              {(selected.files || []).length > 0 && (
                <div>
                  <p className="text-[11px] text-[#7D8EA1] uppercase font-semibold mb-1.5">Attachments</p>
                  <div className="space-y-1.5">
                    {(selected.files || []).map((file) => (
                      <a
                        key={file.id}
                        href={file.url || "#"}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-2 px-2.5 py-1.5 rounded-[8px] bg-[#FAFAF7] hairline-border text-[11px] text-[#16324F] hover:bg-[#F4F2EA]"
                      >
                        <FileText className="w-3.5 h-3.5 text-[#A8822F]" />
                        <span className="truncate">{file.name}</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="px-5 py-3 hairline-t flex items-center justify-end gap-2 flex-wrap">
              {selected.canDecide && (
                <>
                  <button
                    type="button"
                    onClick={() => { setDecision({ event: selected, kind: "deny" }); setDecisionNote(""); }}
                    className="px-3 py-2 rounded-[8px] bg-[#A64545] text-white text-[12px] font-semibold cursor-pointer"
                  >
                    Deny
                  </button>
                  <button
                    type="button"
                    onClick={() => { setDecision({ event: selected, kind: "approve" }); setDecisionNote(""); }}
                    className="px-3 py-2 rounded-[8px] bg-[#4F7A5A] text-white text-[12px] font-semibold cursor-pointer"
                  >
                    Approve
                  </button>
                </>
              )}
              {(canRequestBudget(selected) || canCancel(selected) || canDelete(selected)) && (
                <>
                  {canRequestBudget(selected) && (
                    <button
                      type="button"
                      onClick={() => void openBudget(selected)}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#16324F] hover:bg-[#F4F2EA] cursor-pointer"
                    >
                      <Wallet className="w-3.5 h-3.5" /> Request budget
                    </button>
                  )}
                  {canCancel(selected) && (
                    <button
                      type="button"
                      onClick={() => { setCancelTarget(selected); setCancelReason(""); }}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#A64545] hover:bg-[#FBEAEA] cursor-pointer"
                    >
                      <Ban className="w-3.5 h-3.5" /> Cancel event
                    </button>
                  )}
                  {canDelete(selected) && (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(selected)}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-[8px] bg-[#A64545] text-white text-[12px] font-semibold hover:bg-[#8F3A3A] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete event
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D2135]/40 p-4">
          <form onSubmit={submitCreate} className="w-full max-w-[520px] bg-white rounded-[16px] hairline-border max-h-[90vh] overflow-y-auto">
            <div className="px-5 py-4 hairline-b flex items-center justify-between">
              <h2 className="text-[15px] font-semibold text-[#0D2135]">New event</h2>
              <button type="button" onClick={() => setCreateOpen(false)} aria-label="Close" className="p-1 rounded hover:bg-[#F4F2EA] cursor-pointer">
                <X className="w-4 h-4 text-[#4A6580]" />
              </button>
            </div>
            <div className="px-5 py-4 space-y-3">
              <label className="block">
                <span className="text-[11px] font-semibold text-[#4A6580] uppercase">Title</span>
                <input
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="General assembly"
                  className="mt-1 w-full px-3 py-2 rounded-[8px] hairline-border text-[13px] text-[#0D2135] bg-[#FCFCFA] focus:outline-none focus:ring-2 focus:ring-[#C9A24B]/40"
                />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="block">
                  <span className="text-[11px] font-semibold text-[#4A6580] uppercase">Starts</span>
                  <DateSelects
                    label="Start date"
                    value={form.eventDate}
                    onChange={(eventDate) =>
                      setForm((current) => ({
                        ...current,
                        eventDate,
                        eventEndDate:
                          current.eventEndDate && current.eventEndDate < eventDate
                            ? eventDate
                            : current.eventEndDate,
                        customTimes: {},
                      }))
                    }
                    className="mt-1"
                  />
                </div>
                <div className="block">
                  <span className="text-[11px] font-semibold text-[#4A6580] uppercase">Ends</span>
                  <DateSelects
                    label="End date"
                    value={form.eventEndDate || form.eventDate}
                    min={form.eventDate}
                    onChange={(eventEndDate) =>
                      setForm((current) => ({
                        ...current,
                        eventEndDate: eventEndDate === current.eventDate ? "" : eventEndDate,
                      }))
                    }
                    className="mt-1"
                  />
                  <p className="mt-1 text-[10px] text-[#7D8EA1]">
                    Leave on the start date for a one-day event.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[11px] font-semibold text-[#4A6580] uppercase">Start time</span>
                  <input
                    type="time"
                    value={form.eventTime}
                    onChange={(e) => setForm({ ...form, eventTime: e.target.value })}
                    className="mt-1 w-full px-3 py-2 rounded-[8px] hairline-border text-[13px] text-[#0D2135] bg-[#FCFCFA] focus:outline-none focus:ring-2 focus:ring-[#C9A24B]/40"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] font-semibold text-[#4A6580] uppercase">End time</span>
                  <input
                    type="time"
                    value={form.eventEndTime}
                    onChange={(e) => setForm({ ...form, eventEndTime: e.target.value })}
                    className="mt-1 w-full px-3 py-2 rounded-[8px] hairline-border text-[13px] text-[#0D2135] bg-[#FCFCFA] focus:outline-none focus:ring-2 focus:ring-[#C9A24B]/40"
                  />
                </label>
              </div>
              {formMultiDay && (
                <div className="rounded-[10px] bg-[#FAFAF7] hairline-border p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase text-[#4A6580]">
                      {formDays.length}-day event
                    </span>
                    <div className="inline-flex rounded-[8px] hairline-border overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setForm((current) => ({ ...current, timeMode: "same" }))}
                        className={`px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                          form.timeMode === "same"
                            ? "bg-[#16324F] text-white"
                            : "bg-white text-[#4A6580]"
                        }`}
                      >
                        Same time each day
                      </button>
                      <button
                        type="button"
                        onClick={() => setForm((current) => ({ ...current, timeMode: "custom" }))}
                        className={`px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                          form.timeMode === "custom"
                            ? "bg-[#16324F] text-white"
                            : "bg-white text-[#4A6580]"
                        }`}
                      >
                        Custom times
                      </button>
                    </div>
                  </div>
                  {form.timeMode === "same" ? (
                    <p className="text-[11px] text-[#4A6580]">
                      Every day runs {formatTime(form.eventTime)}
                      {form.eventEndTime ? ` – ${formatTime(form.eventEndTime)}` : ""}.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {formDays.map((day) => {
                        const slot = form.customTimes[day];
                        return (
                          <div key={day} className="flex flex-wrap items-center gap-2">
                            <span className="w-[132px] text-[11px] font-medium text-[#0D2135]">
                              {formatDate(day)}
                            </span>
                            <input
                              type="time"
                              value={slot?.start ?? form.eventTime}
                              onChange={(e) =>
                                setForm((current) => ({
                                  ...current,
                                  customTimes: {
                                    ...current.customTimes,
                                    [day]: {
                                      start: e.target.value,
                                      end: current.customTimes[day]?.end ?? current.eventEndTime,
                                    },
                                  },
                                }))
                              }
                              className="px-2 py-1 rounded-[6px] hairline-border text-[12px] bg-white text-[#0D2135]"
                            />
                            <span className="text-[11px] text-[#7D8EA1]">to</span>
                            <input
                              type="time"
                              value={slot?.end ?? form.eventEndTime}
                              onChange={(e) =>
                                setForm((current) => ({
                                  ...current,
                                  customTimes: {
                                    ...current.customTimes,
                                    [day]: {
                                      start: current.customTimes[day]?.start ?? current.eventTime,
                                      end: e.target.value,
                                    },
                                  },
                                }))
                              }
                              className="px-2 py-1 rounded-[6px] hairline-border text-[12px] bg-white text-[#0D2135]"
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
              <label className="block">
                <span className="text-[11px] font-semibold text-[#4A6580] uppercase">Venue</span>
                <input
                  value={form.venue}
                  onChange={(e) => setForm({ ...form, venue: e.target.value })}
                  placeholder="NEUST Gymnasium"
                  className="mt-1 w-full px-3 py-2 rounded-[8px] hairline-border text-[13px] text-[#0D2135] bg-[#FCFCFA] focus:outline-none focus:ring-2 focus:ring-[#C9A24B]/40"
                />
              </label>
              {isUsg && (
                <label className="block">
                  <span className="text-[11px] font-semibold text-[#4A6580] uppercase">Audience</span>
                  <select
                    value={form.scope}
                    onChange={(e) => setForm({ ...form, scope: e.target.value as EventScope })}
                    className="mt-1 w-full px-3 py-2 rounded-[8px] hairline-border text-[13px] text-[#0D2135] bg-[#FCFCFA] focus:outline-none focus:ring-2 focus:ring-[#C9A24B]/40"
                  >
                    <option value="university">University-wide</option>
                    <option value="usg">USG office only</option>
                    <option value="units">Selected councils</option>
                    <option value="unit_type">By council type</option>
                    <option value="unit">One council</option>
                  </select>
                </label>
              )}
              {isUsg && form.scope === "units" && (
                <div className="max-h-36 overflow-y-auto rounded-[8px] hairline-border p-2 space-y-1">
                  {[...lsgCouncils, ...usgCouncils].map((council) => (
                    <label key={council.id} className="flex items-center gap-2 text-[12px] text-[#0D2135]">
                      <input
                        type="checkbox"
                        checked={form.unitIds.includes(council.id)}
                        onChange={(e) =>
                          setForm((current) => ({
                            ...current,
                            unitIds: e.target.checked
                              ? [...current.unitIds, council.id]
                              : current.unitIds.filter((id) => id !== council.id),
                          }))
                        }
                      />
                      <span>
                        {council.shortName}
                        <span className="ml-1 text-[10px] uppercase text-[#7D8EA1]">{council.type}</span>
                      </span>
                    </label>
                  ))}
                  {lsgCouncils.length + usgCouncils.length === 0 && (
                    <p className="text-[11px] text-[#7D8EA1]">No councils available.</p>
                  )}
                </div>
              )}
              {isUsg && form.scope === "unit_type" && (
                <div className="flex flex-wrap gap-2">
                  {["campus", "department", "college"].map((type) => (
                    <label key={type} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] hairline-border text-[11px] text-[#0D2135] capitalize">
                      <input
                        type="checkbox"
                        checked={form.unitTypes.includes(type)}
                        onChange={(e) =>
                          setForm((current) => ({
                            ...current,
                            unitTypes: e.target.checked
                              ? [...current.unitTypes, type]
                              : current.unitTypes.filter((item) => item !== type),
                          }))
                        }
                      />
                      {type}
                    </label>
                  ))}
                </div>
              )}
              {isUsg && form.scope === "unit" && (
                <label className="block">
                  <span className="text-[11px] font-semibold text-[#4A6580] uppercase">Council</span>
                  <select
                    value={form.unitIds[0] || ""}
                    onChange={(e) => setForm({ ...form, unitIds: e.target.value ? [e.target.value] : [] })}
                    className="mt-1 w-full px-3 py-2 rounded-[8px] hairline-border text-[13px] text-[#0D2135] bg-[#FCFCFA]"
                  >
                    <option value="">Choose a council</option>
                    {lsgCouncils.map((council) => (
                      <option key={council.id} value={council.id}>{council.shortName}</option>
                    ))}
                  </select>
                </label>
              )}
              <label className="block">
                <span className="text-[11px] font-semibold text-[#4A6580] uppercase">Description</span>
                <textarea
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  rows={3}
                  placeholder="What happens at this event?"
                  className="mt-1 w-full px-3 py-2 rounded-[8px] hairline-border text-[13px] text-[#0D2135] bg-[#FCFCFA] focus:outline-none focus:ring-2 focus:ring-[#C9A24B]/40"
                />
              </label>
              {!isUsg && (
                <p className="text-[11px] text-[#A8822F] bg-[#F7EFD8] rounded-[8px] px-3 py-2">
                  This goes to the USG office for approval before it appears on the calendar.
                </p>
              )}
            </div>
            <div className="px-5 py-3 hairline-t flex items-center justify-end gap-2">
              <button type="button" onClick={() => setCreateOpen(false)} className="px-3 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580] cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold disabled:opacity-50 cursor-pointer">
                {saving ? "Saving…" : isUsg ? "Add to calendar" : "Submit for approval"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Decision */}
      {decision && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0D2135]/40 p-4">
          <div className="w-full max-w-[420px] bg-white rounded-[16px] hairline-border p-5 space-y-3">
            <h2 className="text-[15px] font-semibold text-[#0D2135]">
              {decision.kind === "approve" ? "Approve this event?" : "Deny this event?"}
            </h2>
            <p className="text-[12px] text-[#4A6580]">
              <strong>{decision.event.title}</strong>{" "}
              {decision.kind === "approve"
                ? "will be placed on the calendar and the council will be notified."
                : "will not appear on the calendar. The council sees your reason."}
            </p>
            {decision.kind === "deny" && (
              <label className="block">
                <span className="text-[11px] font-semibold text-[#4A6580] uppercase">Reason</span>
                <textarea
                  value={decisionNote}
                  onChange={(e) => setDecisionNote(e.target.value)}
                  rows={3}
                  placeholder="Explain what needs to change"
                  className="mt-1 w-full px-3 py-2 rounded-[8px] hairline-border text-[12px] text-[#0D2135] bg-[#FCFCFA] focus:outline-none focus:ring-2 focus:ring-[#C9A24B]/40"
                />
              </label>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setDecision(null)} className="px-3 py-2 rounded-[10px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580] cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={submitDecision}
                className={`px-4 py-2 rounded-[10px] text-white text-[12px] font-semibold disabled:opacity-50 cursor-pointer ${
                  decision.kind === "approve" ? "bg-[#4F7A5A]" : "bg-[#A64545]"
                }`}
              >
                {saving ? "Saving…" : decision.kind === "approve" ? "Approve event" : "Deny event"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cancel */}
      {cancelTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0D2135]/40 p-4">
          <div className="w-full max-w-[420px] bg-white rounded-[16px] hairline-border p-5 space-y-3">
            <h2 className="text-[15px] font-semibold text-[#0D2135]">Cancel this event?</h2>
            <p className="text-[12px] text-[#4A6580]">
              <strong>{cancelTarget.title}</strong> will be removed from the calendar. Everyone who could see it will be told why.
            </p>
            <label className="block">
              <span className="text-[11px] font-semibold text-[#4A6580] uppercase">Reason</span>
              <textarea
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                rows={3}
                placeholder="Why is this event cancelled?"
                className="mt-1 w-full px-3 py-2 rounded-[8px] hairline-border text-[12px] text-[#0D2135] bg-[#FCFCFA] focus:outline-none focus:ring-2 focus:ring-[#C9A24B]/40"
              />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setCancelTarget(null)} className="px-3 py-2 rounded-[10px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580] cursor-pointer">
                Keep event
              </button>
              <button type="button" disabled={saving} onClick={submitCancel} className="px-4 py-2 rounded-[10px] bg-[#A64545] text-white text-[12px] font-semibold disabled:opacity-50 cursor-pointer">
                {saving ? "Cancelling…" : "Cancel event"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0D2135]/40 p-4">
          <div className="w-full max-w-[420px] bg-white rounded-[16px] hairline-border p-5 space-y-3">
            <h2 className="text-[15px] font-semibold text-[#0D2135]">Delete this event?</h2>
            <p className="text-[12px] text-[#4A6580]">
              <strong>{deleteTarget.title}</strong> will be permanently removed. This cannot be undone.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setDeleteTarget(null)} className="px-3 py-2 rounded-[10px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580] cursor-pointer">
                Keep event
              </button>
              <button type="button" disabled={saving} onClick={submitDelete} className="px-4 py-2 rounded-[10px] bg-[#A64545] text-white text-[12px] font-semibold disabled:opacity-50 cursor-pointer">
                {saving ? "Deleting…" : "Delete event"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Budget */}
      {budgetTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0D2135]/40 p-4">
          <div className="w-full max-w-[560px] bg-white rounded-[16px] hairline-border max-h-[90vh] overflow-y-auto">
            <div className="px-5 py-4 hairline-b flex items-center justify-between">
              <div>
                <h2 className="text-[15px] font-semibold text-[#0D2135]">Request budget</h2>
                <p className="text-[11px] text-[#7D8EA1] mt-0.5">{budgetTarget.title}</p>
              </div>
              <button type="button" onClick={() => setBudgetTarget(null)} aria-label="Close" className="p-1 rounded hover:bg-[#F4F2EA] cursor-pointer">
                <X className="w-4 h-4 text-[#4A6580]" />
              </button>
            </div>
            <div className="px-5 py-4 space-y-3">
              {budgetLoading && (
                <p className="text-[12px] text-[#7D8EA1]">Checking for a linked budget request…</p>
              )}
              {budgetError && (
                <div className="flex items-start gap-2 rounded-[8px] bg-[#FBEAEA] px-3 py-2 text-[11px] text-[#A64545]">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{budgetError}</span>
                </div>
              )}
              {linkedBudget && (
                <div className="rounded-[10px] bg-[#F4F2EA] hairline-border p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-semibold uppercase text-[#7D8EA1]">Linked budget request</p>
                      <p className="text-[12px] font-semibold text-[#0D2135] mt-0.5">
                        {linkedBudget.title || "Budget request"}
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-white text-[10px] font-semibold text-[#4A6580]">
                      {linkedBudget.status ?? "In review"}
                    </span>
                  </div>
                  <p className="text-[12px] text-[#4A6580] mt-1.5 tabular-nums">
                    {php(Number(linkedBudget.requestedTotal ?? 0))} requested
                    {linkedBudget.approvedTotal != null
                      ? ` · ${php(Number(linkedBudget.approvedTotal))} approved`
                      : ""}
                  </p>
                  {linkedBudget.decisionRemark && (
                    <p className="text-[11px] text-[#4A6580] mt-1">{linkedBudget.decisionRemark}</p>
                  )}
                  <ul className="mt-1.5 space-y-0.5">
                    {(linkedBudget.items ?? []).map((item, index) => (
                      <li key={index} className="text-[11px] text-[#7D8EA1]">
                        {item.label}
                        {item.subtotal != null ? ` · ${php(Number(item.subtotal))}` : ""}
                      </li>
                    ))}
                  </ul>
                  <p className="text-[10px] text-[#A8822F] mt-2">
                    {budgetLocked
                      ? "This event already has an active request. Decide it in the budget page before filing another."
                      : "That request was rejected. You may file a new one below."}
                  </p>
                </div>
              )}
              <label className="block">
                <span className="text-[11px] font-semibold text-[#4A6580] uppercase">Request title</span>
                <input
                  value={budgetTitle}
                  onChange={(e) => setBudgetTitle(e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-[8px] hairline-border text-[13px] text-[#0D2135] bg-[#FCFCFA]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] font-semibold text-[#4A6580] uppercase">Justification</span>
                <textarea
                  value={budgetJustification}
                  onChange={(e) => setBudgetJustification(e.target.value)}
                  rows={2}
                  className="mt-1 w-full px-3 py-2 rounded-[8px] hairline-border text-[12px] text-[#0D2135] bg-[#FCFCFA]"
                />
              </label>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-semibold text-[#4A6580] uppercase">Line items</span>
                  <button
                    type="button"
                    onClick={() => setBudgetLines((lines) => [...lines, { label: "", quantity: "1", unitCost: "" }])}
                    className="text-[11px] font-semibold text-[#16324F] hover:underline cursor-pointer"
                  >
                    + Add line
                  </button>
                </div>
                <div className="space-y-2">
                  {budgetLines.map((line, index) => (
                    <div key={index} className="grid grid-cols-[1fr_60px_90px_24px] gap-2 items-center">
                      <input
                        value={line.label}
                        onChange={(e) => setBudgetLines((lines) => lines.map((item, i) => i === index ? { ...item, label: e.target.value } : item))}
                        placeholder="Item"
                        className="px-2 py-1.5 rounded-[6px] hairline-border text-[12px] bg-[#FCFCFA]"
                      />
                      <input
                        type="number"
                        min="1"
                        value={line.quantity}
                        onChange={(e) => setBudgetLines((lines) => lines.map((item, i) => i === index ? { ...item, quantity: e.target.value } : item))}
                        className="px-2 py-1.5 rounded-[6px] hairline-border text-[12px] bg-[#FCFCFA]"
                      />
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={line.unitCost}
                        onChange={(e) => setBudgetLines((lines) => lines.map((item, i) => i === index ? { ...item, unitCost: e.target.value } : item))}
                        placeholder="Unit cost"
                        className="px-2 py-1.5 rounded-[6px] hairline-border text-[12px] bg-[#FCFCFA]"
                      />
                      <button
                        type="button"
                        onClick={() => setBudgetLines((lines) => lines.length > 1 ? lines.filter((_, i) => i !== index) : lines)}
                        aria-label="Remove line"
                        className="p-1 rounded hover:bg-[#FBEAEA] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5 text-[#A64545]" />
                      </button>
                    </div>
                  ))}
                </div>
                <p className="text-right text-[12px] font-semibold text-[#0D2135] mt-2">Total: {php(budgetTotal)}</p>
              </div>
            </div>
            <div className="px-5 py-3 hairline-t flex items-center justify-end gap-2">
              <button type="button" onClick={() => setBudgetTarget(null)} className="px-3 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580] cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                disabled={saving || budgetLoading || budgetLocked}
                onClick={submitBudget}
                title={budgetLocked ? "This event already has an active budget request." : undefined}
                className="px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold disabled:opacity-50 cursor-pointer"
              >
                {saving ? "Filing…" : "File budget request"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
