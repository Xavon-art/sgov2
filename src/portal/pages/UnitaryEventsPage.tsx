import React, { useEffect, useEffectEvent, useState, type FormEvent } from "react";
import { Calendar as CalendarIcon, MapPin, Plus, RefreshCw } from "lucide-react";
import { useAuth } from "../PortalContext";
import { SummaryStrip } from "../components/ui/SummaryStrip";

type EventItem = {
  id: string;
  title: string;
  description?: string | null;
  eventDate: string;
  eventTime?: string | null;
  venue?: string | null;
  scope?: string;
  source?: string;
  status?: string;
  honorStatus?: string;
  cancelledAt?: string | null;
  createdAt?: string;
};

type EventsPayload = { ok: boolean; events?: EventItem[]; message?: string };

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "No date";
  try {
    return new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString("en-PH", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

function isCancelled(event: EventItem): boolean {
  return Boolean(event.cancelledAt) || event.status === "cancelled";
}

export const UnitaryEventsPage: React.FC = () => {
  const { pushToast, triggerRefresh } = useAuth();
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [venue, setVenue] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useEffectEvent(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/events", { cache: "no-store" });
      const payload = (await res.json().catch(() => ({}))) as EventsPayload;
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Unable to load council events.");
      setEvents(payload.events ?? []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load council events.");
    } finally {
      setLoading(false);
    }
  });

  useEffect(() => {
    void load();
  }, [load]);

  async function create(event: FormEvent) {
    event.preventDefault();
    if (title.trim().length < 3 || !date) {
      pushToast("Add event details", "Give the event a title and a date.", "warning");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          eventDate: date,
          venue: venue.trim(),
          scope: "org",
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string };
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Unable to create the event.");
      setTitle("");
      setDate("");
      setVenue("");
      setShowForm(false);
      pushToast("Event added", "It is on the council calendar now.", "success");
      triggerRefresh();
      void load();
    } catch (cause) {
      pushToast("Could not add event", cause instanceof Error ? cause.message : "Please try again.", "error");
    } finally {
      setSaving(false);
    }
  }

  // Unitary accounts are the only event authors in their organization.
  const councilEvents = events.filter((event) => event.source !== "lsg");
  const active = councilEvents.filter((event) => !isCancelled(event));
  const cancelled = councilEvents.filter(isCancelled);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow">Unitary dashboard</p>
          <h1 className="font-serif-title mt-1 text-[28px] leading-[36px] font-semibold text-[var(--color-ink-deep)]">
            Council events
          </h1>
          <p className="mt-1 text-[13px] text-[var(--color-ink-soft)]">
            Created for the single council. No local proposals or approval queue.
          </p>
        </div>
        <div className="flex items-center gap-2 self-start">
          <button
            type="button"
            onClick={() => {
              triggerRefresh();
              void load();
              pushToast("Events refreshed", "The council calendar is current.", "success");
            }}
            className="inline-flex h-11 items-center gap-2 rounded-[8px] bg-white hairline-border px-3 text-[12px] font-semibold text-[var(--color-ink)] hover:bg-[var(--color-canvas-sunk)] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setShowForm((value) => !value)}
            className="inline-flex h-11 items-center gap-2 rounded-[8px] bg-[var(--color-ink)] px-3 text-[12px] font-semibold text-white hover:bg-[var(--color-ink-deep)] cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {showForm ? "Close form" : "New council event"}
          </button>
        </div>
      </div>

      <SummaryStrip
        items={[
          { label: "On calendar", value: active.length, sublabel: "Council events", accent: "default" },
          { label: "Cancelled", value: cancelled.length, sublabel: "Archived with reason", accent: "default" },
        ]}
        caption="All time · council-created only"
      />

      {showForm ? (
        <form
          data-tour="unitary-events-form"
          onSubmit={(event) => void create(event)}
          className="rounded-[16px] bg-white hairline-border p-5"
        >
          <p className="text-[13px] font-semibold text-[var(--color-ink-deep)]">Add to the council calendar</p>
          <p className="mt-0.5 text-[11px] text-[var(--color-ink-soft)]">
            Central-created events are honoured immediately.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <label className="block">
              <span className="text-[11px] font-semibold text-[var(--color-ink-soft)]">Title</span>
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Council meeting"
                className="mt-1 h-11 w-full rounded-[8px] hairline-border px-3 text-[12px]"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold text-[var(--color-ink-soft)]">Date</span>
              <input
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
                className="mt-1 h-11 w-full rounded-[8px] hairline-border px-3 text-[12px]"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold text-[var(--color-ink-soft)]">Venue</span>
              <input
                value={venue}
                onChange={(event) => setVenue(event.target.value)}
                placeholder="Council hall"
                className="mt-1 h-11 w-full rounded-[8px] hairline-border px-3 text-[12px]"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="mt-4 h-11 rounded-[8px] bg-[var(--color-ink)] px-4 text-[12px] font-semibold text-white cursor-pointer disabled:opacity-50"
          >
            {saving ? "Adding…" : "Add event"}
          </button>
        </form>
      ) : null}

      <section data-tour="events-calendar" className="rounded-[16px] bg-white hairline-border overflow-hidden">
        <div className="border-b border-[rgba(22,50,79,0.08)] px-5 py-4">
          <h2 className="text-[15px] font-semibold text-[var(--color-ink-deep)]">Calendar</h2>
        </div>
        {error ? (
          <p className="px-5 py-8 text-center text-[12px] text-[#A64545]">{error}</p>
        ) : loading ? (
          <div className="h-48 animate-pulse bg-[var(--color-canvas-sunk)]" />
        ) : active.length === 0 ? (
          <p className="px-5 py-8 text-center text-[12px] text-[var(--color-ink-muted)]">
            No council events yet. Add the first one above.
          </p>
        ) : (
          <div className="divide-y divide-[rgba(22,50,79,0.08)]">
            {active.map((event) => (
              <div key={event.id} className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-[12px] font-semibold text-[var(--color-ink-deep)]">{event.title}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--color-ink-soft)]">
                    <span className="inline-flex items-center gap-1.5">
                      <CalendarIcon className="h-3.5 w-3.5" />
                      {formatDate(event.eventDate)}
                    </span>
                    {event.venue ? (
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5" />
                        {event.venue}
                      </span>
                    ) : null}
                  </div>
                </div>
                <span className="self-start rounded-full bg-[#EAF2EC] px-2.5 py-1 text-[10px] font-semibold text-[#4F7A5A]">
                  On calendar
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {cancelled.length > 0 ? (
        <section className="rounded-[16px] bg-white hairline-border p-5">
          <h2 className="text-[13px] font-semibold text-[var(--color-ink-deep)]">Cancelled</h2>
          <div className="mt-3 space-y-2">
            {cancelled.map((event) => (
              <p key={event.id} className="text-[12px] text-[var(--color-ink-soft)]">
                {event.title} · {formatDate(event.eventDate)}
              </p>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
};
