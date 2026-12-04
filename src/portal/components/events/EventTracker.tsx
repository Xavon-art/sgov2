import React from "react";
import { BadgeCheck, CalendarCheck2, Clock3, RotateCcw, Send } from "lucide-react";

/** Minimal shape the tracker needs; the Events page row is a superset. */
export type EventTrackable = {
  title?: string;
  eventDate?: string | null;
  source?: string | null;
  status?: string | null;
  honorStatus?: string | null;
  cancelledAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type EventStage = "pending" | "on_calendar" | "denied" | "cancelled";

export function eventIsCancelled(event: EventTrackable): boolean {
  return Boolean(event.cancelledAt) || event.status === "cancelled";
}

export function eventIsDenied(event: EventTrackable): boolean {
  return (
    !eventIsCancelled(event) &&
    (event.honorStatus === "not_honored" || event.status === "rejected")
  );
}

/** USG posts are honoured on publish, so they land on the calendar right away. */
export function eventIsOnCalendar(event: EventTrackable): boolean {
  if (eventIsCancelled(event) || eventIsDenied(event)) return false;
  return event.honorStatus === "honored" || event.status === "honored";
}

export function eventIsPending(event: EventTrackable): boolean {
  if (eventIsCancelled(event) || eventIsOnCalendar(event) || eventIsDenied(event)) return false;
  return event.honorStatus === "pending" || event.status === "claimed";
}

export function eventStage(event: EventTrackable): EventStage {
  if (eventIsCancelled(event)) return "cancelled";
  if (eventIsDenied(event)) return "denied";
  if (eventIsOnCalendar(event)) return "on_calendar";
  return "pending";
}

export function eventStageText(event: EventTrackable): string {
  const stage = eventStage(event);
  if (stage === "cancelled") return "Cancelled";
  if (stage === "denied") return "Denied";
  if (stage === "on_calendar") return "On calendar";
  return event.source === "usg" ? "Posted" : "Awaiting USG";
}

export function eventStageClass(stage: EventStage): string {
  if (stage === "cancelled" || stage === "denied") return "bg-[#FBEAEA] text-[#A64545]";
  if (stage === "on_calendar") return "bg-[#EAF2EC] text-[#4F7A5A]";
  return "bg-[#F7EFD8] text-[#A8822F]";
}

/** Short relative time used by the tracker details. */
export function eventWhen(value?: string | null): string {
  if (!value) return "—";
  const stamp = new Date(value).getTime();
  if (Number.isNaN(stamp)) return "—";
  const minutes = Math.round((Date.now() - stamp) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(value).toLocaleDateString("en-PH", { month: "short", day: "numeric" });
}

export type EventSchedule = {
  eventDate?: string | null;
  endDate?: string | null;
};

/** Every calendar day the event covers, as YYYY-MM-DD keys. */
export function eventDateKeys(event: EventSchedule): string[] {
  const start = (event.eventDate || "").slice(0, 10);
  const end = (event.endDate || start).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(end) || end < start) return [start];

  const keys: string[] = [];
  const [year, month, day] = start.split("-").map(Number);
  const cursor = new Date(year, month - 1, day);
  const [lastYear, lastMonth, lastDay] = end.split("-").map(Number);
  const last = new Date(lastYear, lastMonth - 1, lastDay);
  // Cap the walk so a bad row cannot spin the tab.
  while (cursor <= last && keys.length < 366) {
    keys.push(
      `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}-${String(cursor.getDate()).padStart(2, "0")}`,
    );
    cursor.setDate(cursor.getDate() + 1);
  }
  return keys;
}

export function eventIsMultiDay(event: EventSchedule): boolean {
  return eventDateKeys(event).length > 1;
}

type Node = {
  key: string;
  label: string;
  detail: string;
  state: "done" | "current" | "pending" | "failed";
  icon: React.ComponentType<{ className?: string }>;
};

function nodes(event: EventTrackable): Node[] {
  const cancelled = eventIsCancelled(event);
  const denied = eventIsDenied(event);
  const approved = eventIsOnCalendar(event);
  const usgPost = event.source === "usg";

  return [
    {
      key: "posted",
      label: usgPost ? "Posted" : "Requested",
      detail: eventWhen(event.createdAt),
      state: "done",
      icon: Send,
    },
    {
      key: "review",
      label: "Review",
      detail: usgPost
        ? "Auto-approved"
        : cancelled
          ? "Closed"
          : approved || denied
            ? eventWhen(event.updatedAt)
            : "Waiting for USG",
      state: usgPost || approved || denied ? "done" : "current",
      icon: Clock3,
    },
    {
      key: "decision",
      label: cancelled ? "Cancelled" : denied ? "Denied" : approved ? "On calendar" : "Decision",
      detail: cancelled
        ? eventWhen(event.updatedAt)
        : denied
          ? eventWhen(event.updatedAt)
          : approved
            ? event.eventDate?.slice(0, 10) || "Scheduled"
            : "Waiting for USG",
      state: cancelled || denied ? "failed" : approved ? "done" : "pending",
      icon: cancelled ? RotateCcw : denied ? RotateCcw : approved ? CalendarCheck2 : BadgeCheck,
    },
  ];
}

function dotClass(state: Node["state"]): string {
  if (state === "done") return "bg-[#16324F] border-[#16324F] text-white";
  if (state === "current") return "bg-[#FBF3DE] border-[#A8822F] text-[#A8822F] ring-4 ring-[#F1E4C3]";
  if (state === "failed") return "bg-[#A64545] border-[#A64545] text-white";
  return "bg-white border-[rgba(22,50,79,0.2)] text-[#9AA8B6]";
}

function lineClass(state: Node["state"]): string {
  if (state === "done") return "bg-[#16324F]";
  if (state === "failed") return "bg-[#A64545]";
  if (state === "current") return "bg-[#E7D3A1]";
  return "bg-[rgba(22,50,79,0.15)]";
}

/** Same compact tracker used on Spend: Requested → Review → On calendar. */
export const EventTracker: React.FC<{ event: EventTrackable; className?: string }> = ({
  event,
  className,
}) => {
  const all = nodes(event);
  const active = all.find((node) => node.state === "current") ?? all[all.length - 1];
  const ActiveIcon = active.icon;
  const tone =
    active.state === "failed"
      ? "text-[#A64545]"
      : active.state === "current"
        ? "text-[#A8822F]"
        : "text-[#16324F]";
  return (
    <span className={`inline-flex flex-wrap items-center gap-2 ${className ?? ""}`}>
      <span className="inline-flex items-center">
        {all.map((node, index) => {
          const Icon = node.icon;
          return (
            <span key={node.key} className="inline-flex items-center">
              <span
                title={`${node.label} — ${node.detail}`}
                className={`flex h-[18px] w-[18px] items-center justify-center rounded-full border ${dotClass(node.state)}`}
              >
                <Icon className="h-2.5 w-2.5" />
              </span>
              {index < all.length - 1 && (
                <span className={`h-[2px] w-5 ${lineClass(all[index + 1].state)}`} />
              )}
            </span>
          );
        })}
      </span>
      <span className={`inline-flex items-center gap-1 text-[11px] font-semibold ${tone}`}>
        <ActiveIcon className="h-3 w-3" />
        {active.label}
        <span className="font-normal text-[#7D8EA1]">· {active.detail}</span>
      </span>
    </span>
  );
};

/** Stacked version for the event detail panel. */
export const EventTrackerFull: React.FC<{ event: EventTrackable }> = ({ event }) => {
  const all = nodes(event);
  return (
    <ol className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      {all.map((node, index) => {
        const Icon = node.icon;
        return (
          <li
            key={node.key}
            className={`flex items-start gap-2 rounded-[10px] border px-3 py-2.5 ${
              node.state === "failed"
                ? "border-[#A64545]/25 bg-[#FBEAEA]/60"
                : node.state === "done"
                  ? "border-[#16324F]/15 bg-[#F4F7FA]"
                  : node.state === "current"
                    ? "border-[#E7D3A1] bg-[#FBF7EC]"
                    : "border-[rgba(22,50,79,0.10)] bg-[#FAFAF7]"
            }`}
          >
            <span
              className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border ${dotClass(node.state)}`}
            >
              <Icon className="h-3.5 w-3.5" />
            </span>
            <span className="min-w-0">
              <span
                className={`block text-[12px] font-semibold ${
                  node.state === "failed" ? "text-[#A64545]" : "text-[#0D2135]"
                }`}
              >
                {index + 1}. {node.label}
              </span>
              <span className="block text-[10px] text-[#7D8EA1]">{node.detail}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
};
