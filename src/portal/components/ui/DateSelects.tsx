import React from "react";

type DateParts = {
  year: number;
  month: number;
  day: number;
  hour?: number;
  minute?: number;
};

type DateSelectsProps = {
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  label?: string;
  disabled?: boolean;
  className?: string;
  withTime?: boolean;
  /** Time-of-day used until the caller picks one, as HH:MM. Defaults to 09:00. */
  defaultTime?: string;
};

function fallbackTimeOf(value?: string): { hour: number; minute: number } {
  const match = /^(\d{2}):(\d{2})$/.exec(value || "");
  if (!match) return { hour: 9, minute: 0 };
  return { hour: Math.min(23, Number(match[1])), minute: Math.min(59, Number(match[2])) };
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function plusYears(years: number): string {
  const d = new Date();
  return `${d.getFullYear() + years}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function partsOf(value: string): DateParts | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(value || "");
  if (!match) return null;
  const parts: DateParts = {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
  if (match[4] && match[5]) {
    parts.hour = Number(match[4]);
    parts.minute = Number(match[5]);
  }
  return parts;
}

function format(p: DateParts, withTime = false, fallback = { hour: 9, minute: 0 }): string {
  const date = `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
  if (!withTime) return date;
  return `${date}T${String(p.hour ?? fallback.hour).padStart(2, "0")}:${String(p.minute ?? fallback.minute).padStart(2, "0")}`;
}

function daysIn(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

/**
 * Month/day/year selects in place of the browser calendar popup. Past dates are
 * disabled by default; callers that genuinely need history can pass an older
 * `min` (date appointed, survey date answers, and so on).
 */
export const DateSelects: React.FC<DateSelectsProps> = ({
  value,
  onChange,
  min,
  max,
  label = "Date",
  disabled = false,
  className = "",
  withTime = false,
  defaultTime,
}) => {
  const fallback = fallbackTimeOf(defaultTime);
  const floor = min || today();
  const ceiling = max || plusYears(5);
  const selected = partsOf(value);
  const lower = partsOf(floor) ?? partsOf(today())!;
  const upper = partsOf(ceiling) ?? partsOf(plusYears(5))!;
  const base = selected ?? lower;

  const startYear = Math.min(lower.year, Math.max(upper.year - 60, selected?.year ?? lower.year));
  const endYear = Math.max(upper.year, selected?.year ?? lower.year);
  const years = Array.from({ length: endYear - startYear + 1 }, (_, i) => startYear + i);
  const minuteOptions = Array.from({ length: 12 }, (_, i) => i * 5);
  if (!minuteOptions.includes(fallback.minute)) minuteOptions.push(fallback.minute);
  minuteOptions.sort((a, b) => a - b);

  const emit = (patch: Partial<DateParts>) => {
    const next = { ...base, ...patch };
    next.day = Math.min(next.day, daysIn(next.year, next.month));
    let iso = format(next, withTime, fallback);
    const day = iso.slice(0, 10);
    const fallbackTime = `${String(fallback.hour).padStart(2, "0")}:${String(fallback.minute).padStart(2, "0")}`;
    if (day < floor) iso = withTime ? `${floor}T${fallbackTime}` : floor;
    if (day > ceiling) iso = withTime ? `${ceiling}T${fallbackTime}` : ceiling;
    onChange(iso);
  };

  const selectClass =
    "px-2 py-1.5 rounded-[6px] hairline-border text-[12px] bg-white text-[#0D2135] disabled:opacity-50 cursor-pointer";

  return (
    <div role="group" aria-label={label} className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      <select
        aria-label={`${label} month`}
        value={selected?.month ?? ""}
        onChange={(e) => emit({ month: Number(e.target.value) })}
        disabled={disabled}
        className={selectClass}
      >
        {!selected && <option value="">Month</option>}
        {MONTHS.map((name, index) => {
          const month = index + 1;
          const first = format({ ...base, month, day: 1 });
          const last = format({ ...base, month, day: daysIn(base.year, month) });
          return (
            <option key={name} value={month} disabled={last < floor || first > ceiling}>
              {name}
            </option>
          );
        })}
      </select>
      <select
        aria-label={`${label} day`}
        value={selected?.day ?? ""}
        onChange={(e) => emit({ day: Number(e.target.value) })}
        disabled={disabled}
        className={selectClass}
      >
        {!selected && <option value="">Day</option>}
        {Array.from({ length: daysIn(base.year, base.month) }, (_, i) => i + 1).map((day) => {
          const iso = format({ ...base, day });
          return (
            <option key={day} value={day} disabled={iso < floor || iso > ceiling}>
              {day}
            </option>
          );
        })}
      </select>
      <select
        aria-label={`${label} year`}
        value={selected?.year ?? ""}
        onChange={(e) => emit({ year: Number(e.target.value) })}
        disabled={disabled}
        className={selectClass}
      >
        {!selected && <option value="">Year</option>}
        {years.map((year) => (
          <option key={year} value={year} disabled={year < lower.year || year > upper.year}>
            {year}
          </option>
        ))}
      </select>
      {withTime && (
        <>
          <select
            aria-label={`${label} hour`}
            value={selected?.hour ?? fallback.hour}
            onChange={(e) => emit({ hour: Number(e.target.value) })}
            disabled={disabled}
            className={selectClass}
          >
            {Array.from({ length: 24 }, (_, i) => i).map((hour) => (
              <option key={hour} value={hour}>
                {String(hour).padStart(2, "0")}
              </option>
            ))}
          </select>
          <select
            aria-label={`${label} minute`}
            value={selected?.minute ?? fallback.minute}
            onChange={(e) => emit({ minute: Number(e.target.value) })}
            disabled={disabled}
            className={selectClass}
          >
            {minuteOptions.map((minute) => (
              <option key={minute} value={minute}>
                {String(minute).padStart(2, "0")}
              </option>
            ))}
          </select>
        </>
      )}
    </div>
  );
};
