import type { ReactNode } from "react";
import {
  DEFAULT_PKT_DEADLINE_TIME,
  formatPktDeadline,
  isPktClockTime,
  pktDateTimeToUtcIso,
} from "@/lib/pktTime";

/**
 * Date plus a Pakistan-time clock, matching the application deadline field:
 * the time sits beside the date, "PKT" labels it, and a hint states the instant.
 */
export function PktDateTimeField({
  dateId,
  label,
  date,
  time,
  onDateChange,
  onTimeChange,
  defaultTime = DEFAULT_PKT_DEADLINE_TIME,
  spokenDefault,
  verb,
  timeAriaLabel,
  invalidClass,
  error,
  showTime = true,
}: {
  dateId: string;
  label: string;
  date: string;
  time: string;
  onDateChange: (value: string) => void;
  onTimeChange: (value: string) => void;
  /** HH:MM used when the time input is cleared. */
  defaultTime?: string;
  /** Spoken default, e.g. "12:00 AM" or "11:59 PM". */
  spokenDefault: string;
  /** Hint verb once a date is set: "Opens", "Closes", "Starts", or "Ends". */
  verb: string;
  timeAriaLabel: string;
  invalidClass: string;
  error: ReactNode;
  /** Drive end hides the clock until a date is chosen. */
  showTime?: boolean;
}) {
  const hintId = `${dateId}Hint`;
  const instant = date ? formatPktDeadline(pktDateTimeToUtcIso(date, time, defaultTime)) : null;
  const hint = instant
    ? `${verb} ${instant}.`
    : `Pakistan time (PKT, UTC+5). Defaults to ${spokenDefault}.`;

  return (
    <div className="form-group">
      <label htmlFor={dateId} className="form-label">{label}</label>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-[10rem] flex-1">
          <input
            id={dateId}
            type="date"
            aria-describedby={hintId}
            className={`form-input font-mono${invalidClass}`}
            value={date}
            onChange={(e) => onDateChange(e.target.value)}
          />
        </div>
        {showTime && (
          <div className="flex items-center gap-2">
            <div className="w-[8.75rem]">
              <input
                id={`${dateId}Time`}
                type="time"
                aria-label={timeAriaLabel}
                aria-describedby={hintId}
                className={`form-input font-mono${invalidClass}`}
                value={time}
                onChange={(e) => onTimeChange(e.target.value)}
                onBlur={() => {
                  if (!isPktClockTime(time)) onTimeChange(defaultTime);
                }}
              />
            </div>
            <span
              className="shrink-0 text-xs font-semibold tracking-wide text-[var(--ink-2)]"
              title="Pakistan Standard Time (Asia/Karachi, UTC+5)"
            >
              PKT
            </span>
          </div>
        )}
      </div>
      <p id={hintId} className="field-hint">{hint}</p>
      {error}
    </div>
  );
}
