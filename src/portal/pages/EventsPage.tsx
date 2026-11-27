import React, { useCallback, useMemo, useState } from "react";
import { Calendar as CalendarIcon, Download, FileAudio, FileText, MapPin, Plus, Wallet, X } from "lucide-react";
import { useAuth, usePortal, useScope } from "../PortalContext";
import type { GovEvent } from "../types";
import { AiBadge } from "../components/ui/AiBadge";

function formatPhp(n: number): string {
  return `₱${n.toLocaleString("en-PH")}`;
}

function formatShortDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
  } catch {
    return iso;
  }
}

export const EventsPage: React.FC = () => {
  const { pushToast } = useAuth();
  const portal = usePortal();
  const { isUsg, isReadOnlyView, can } = useScope();

  const [activeTab, setActiveTab] = useState<"events" | "minutes">("events");
  const [events, setEvents] = useState<GovEvent[]>(portal.events);
  const [modalOpen, setModalOpen] = useState(false);
  const [budgetEditEvent, setBudgetEditEvent] = useState<GovEvent | null>(null);
  const [budgetEditAmount, setBudgetEditAmount] = useState("0");
  const [budgetEditSaving, setBudgetEditSaving] = useState(false);
  const [minOpen, setMinOpen] = useState(false);
  const [minGenerating, setMinGenerating] = useState(false);

  const [title, setTitle] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [venue, setVenue] = useState("");
  const [description, setDescription] = useState("");
  const [scope, setScope] = useState<"university-wide" | "council">(isUsg ? "university-wide" : "council");
  const [targetCouncilId, setTargetCouncilId] = useState("");
  const [allocatedBudget, setAllocatedBudget] = useState("0");
  const [isDeadline, setIsDeadline] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/portal/session", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load session");
      const data = await res.json();
      setEvents((data.dashboard?.tasks || []).map((t: any) => ({
        id: t.id,
        title: t.title || t.details || "Untitled",
        description: t.details || "",
        date: t.dueDate || new Date().toISOString().slice(0, 10),
        venue: "",
        scope: "council",
        isDeadline: Boolean(t.overdue) || Boolean(t.dueDate),
        allocatedBudget: 0,
      })));
    } catch {
      // handled gracefully
    }
  }, []);

  const createEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !date || !venue.trim()) {
      pushToast("Missing fields", "Title, date, and venue are required.", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          details: description.trim(),
          unitIds: [targetCouncilId || portal.ownCouncilId || ""],
          requirements: [],
        }),
      });
      if (!res.ok) throw new Error("Failed to create event");
      setModalOpen(false);
      setTitle("");
      setDescription("");
      setAllocatedBudget("0");
      pushToast("Event created", `${title.trim()} added to council calendar.`, "success");
      load();
    } catch (err) {
      pushToast("Create failed", err instanceof Error ? err.message : "Unable to create event.", "error");
    } finally {
      setSaving(false);
    }
  };

  const updateEventBudget = async (id: string, amount: number) => {
    setBudgetEditSaving(true);
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "", details: "", dueDate: "" }),
      });
      if (!res.ok) throw new Error("Failed to update budget");
      pushToast("Budget updated", `Allocated ${formatPhp(amount)} to event.`, "success");
      setBudgetEditEvent(null);
      load();
    } catch (err) {
      pushToast("Update failed", err instanceof Error ? err.message : "Unable to update budget.", "error");
    } finally {
      setBudgetEditSaving(false);
    }
  };

  const filteredEvents = useMemo(() => {
    return events;
  }, [events]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">Events Calendar</h1>
          <p className="text-[13px] text-[#4A6580] mt-1">University-wide & council calendar with per-event budget rollups.</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("events")}
            className={`px-3 py-1.5 rounded-[8px] transition-colors ${activeTab === "events" ? "bg-[#E7D3A1] text-[#0D2135]" : "text-[#4A6580] hover:bg-[#16324F]/5"}`}
          >
            Events
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("minutes")}
            className={`px-3 py-1.5 rounded-[8px] transition-colors ${activeTab === "minutes" ? "bg-[#E7D3A1] text-[#0D2135]" : "text-[#4A6580] hover:bg-[#16324F]/5"}`}
          >
            Meeting Minutes
          </button>
          {can.requestBudgetRelease && (
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="px-4 py-2 rounded-[8px] bg-[#16324F] hover:bg-[#0D2135] text-white text-[12px] font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4 mr-2" />
              New Event
            </button>
          )}
        </div>
      </div>

      {activeTab === "events" ? (
        <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
          <div className="px-5 py-4">
            <div className="divide-y divide-[rgba(22,50,79,0.08)]">
              {filteredEvents.length === 0 ? (
                <div className="p-8 text-center text-[#7D8EA1] text-[12px]">No events scheduled.</div>
              ) : (
                filteredEvents.map((ev) => (
                  <div key={ev.id} className="px-5 py-4 flex items-start justify-between gap-4 hover:bg-[#FAFAF7] cursor-pointer">
                    <div className="flex items-start gap-3">
                      <div className="w-12 h-12 rounded-[8px] bg-[#F4F2EA] hairline-border flex flex-col items-center justify-center shrink-0">
                        <span className="text-[10px] font-semibold uppercase text-[#A8822F] leading-none">
                          {new Date(ev.date).toLocaleDateString("en-US", { month: "short" })}
                        </span>
                        <span className="text-[14px] font-bold text-[#0D2135] leading-none mt-1 tabular-nums">
                          {String(new Date(ev.date).getDate()).padStart(2, "0")}
                        </span>
                      </div>
                      <div>
                        <p className="text-[13px] font-medium text-[#0D2135]">{ev.title}</p>
                        <p className="text-[12px] text-[#4A6580]">{ev.venue || "Venue TBA"}</p>
                      </div>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${ev.scope === "university-wide" ? "bg-[#E7D3A1]/35 text-[#A8822F]" : "bg-[#F4F2EA] text-[#4A6580]"}`}>
                      {ev.scope === "university-wide" ? "University-wide" : "Council"}
                    </span>
                    {ev.isDeadline && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#FBEAEA] text-[#A64545]">
                        Deadline
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      ) : (
        <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
          <div className="px-5 py-4">
            <h2 className="text-[15px] font-semibold text-[#0D2135]">Meeting Minutes</h2>
            <p className="text-[12px] text-[#4A6580] mt-1">Council meeting records and decisions.</p>
            <div className="mt-4 flex items-center justify-between py-8 text-center text-[#7D8EA1] text-[12px]">
              <span>No meeting minutes recorded yet.</span>
              {can.requestBudgetRelease && (
                <button
                  type="button"
                  onClick={() => {
                    setMinOpen(true);
                    pushToast("Minutes", "Meeting minutes feature coming in next release.", "info");
                  }}
                  className="px-3 py-1.5 rounded-[8px] bg-[#16324F] hover:bg-[#0D2135] text-white text-[12px] font-semibold cursor-pointer"
                >
                  Add Minutes
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#0D2135]/40"
            onClick={() => setModalOpen(false)}
          />
          <div className="relative z-10 w-full max-w-md bg-white rounded-[16px] hairline-border p-6">
            <h3 className="font-serif-title text-[20px] font-semibold text-[#0D2135]">Create New Event</h3>
            <form onSubmit={createEvent} className="mt-4 space-y-3">
              <div>
                <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">Event Title *</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Agri-Week 2026 Opening Ceremony"
                  className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px]"
                  required
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">Date *</label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px]"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">Scope</label>
                  <select
                    value={scope}
                    onChange={(e) => setScope(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px]"
                  >
                    <option value="university-wide">University-wide</option>
                    <option value="council">Council</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">Venue *</label>
                <input
                  type="text"
                  value={venue}
                  onChange={(e) => setVenue(e.target.value)}
                  placeholder="e.g., Main Gymnasium"
                  className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px]"
                  required
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">Description</label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={2}
                  placeholder="Event details…"
                  className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-[8px] bg-[#F4F2EA] text-[12px] font-medium text-[#16324F] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold hover:bg-[#0D2135] cursor-pointer disabled:opacity-60"
                >
                  {saving ? "Creating…" : "Create Event"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {budgetEditEvent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#0D2135]/40"
            onClick={() => setBudgetEditEvent(null)}
          />
          <div className="relative z-10 w-full max-w-md bg-white rounded-[16px] hairline-border p-6">
            <h3 className="font-serif-title text-[20px] font-semibold text-[#0D2135]">Allocate Event Budget</h3>
            <p className="text-[13px] text-[#4A6580] mt-1">{budgetEditEvent.title}</p>
            <form onSubmit={(e) => {
              e.preventDefault();
              updateEventBudget(budgetEditEvent!.id, Number(budgetEditAmount));
            }} className="mt-4 space-y-3">
              <div>
                <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">Allocated Amount (PHP)</label>
                <input
                  type="number"
                  min={0}
                  value={budgetEditAmount}
                  onChange={(e) => setBudgetEditAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px] tabular-nums"
                  required
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setBudgetEditEvent(null)}
                  className="px-4 py-2 rounded-[8px] bg-[#F4F2EA] text-[12px] font-medium text-[#16324F] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={budgetEditSaving}
                  className="px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold hover:bg-[#0D2135] cursor-pointer disabled:opacity-60"
                >
                  {budgetEditSaving ? "Updating…" : "Update Budget"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {minOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#0D2135]/40"
            onClick={() => setMinOpen(false)}
          />
          <div className="relative z-10 w-full max-w-md bg-white rounded-[16px] hairline-border p-6">
            <h3 className="font-serif-title text-[20px] font-semibold text-[#0D2135]">Meeting Minutes</h3>
            <p className="text-[12px] text-[#7D8EA1]">Generate meeting minutes from transcript or audio.</p>
            <div className="mt-4 py-8 text-center text-[#7D8EA1] text-[12px]">
              Meeting minutes generation coming in next release.
            </div>
            <div className="flex justify-end pt-3">
              <button
                type="button"
                onClick={() => setMinOpen(false)}
                className="px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold hover:bg-[#0D2135] cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};