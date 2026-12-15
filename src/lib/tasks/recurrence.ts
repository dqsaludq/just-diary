import { DateTime } from "luxon";
import { DEFAULT_TIMEZONE, todayIsoDate } from "@/lib/datetime";
import type { Task } from "@/types/database";

/**
 * Enforces the strict Diary Date Rule:
 * - Today and all past dates are open & editable.
 * - Future dates are strictly disallowed in the Diary.
 */
export function isDiaryDateAllowed(
  entryDateIso: string,
  tz: string = DEFAULT_TIMEZONE,
  referenceTodayIso?: string
): { allowed: boolean; todayIso: string; reason?: string } {
  const todayIso = referenceTodayIso || todayIsoDate(tz);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entryDateIso)) {
    return { allowed: false, todayIso, reason: "Invalid date format." };
  }
  if (entryDateIso > todayIso) {
    return {
      allowed: false,
      todayIso,
      reason:
        "Future dates are disabled in Diary. Add future plans through Tasks or Calendar/Planner instead.",
    };
  }
  return { allowed: true, todayIso };
}

/**
 * Determines whether a task (one-time or recurring) is scheduled on `isoDate` in `tz`.
 * Supports:
 * - none: exact due_date === isoDate
 * - daily: every day starting from start_date / due_date
 * - weekly: selected daysOfWeek (0=Sun..6=Sat), e.g., Monday (1) & Thursday (4)
 * - monthly: selected dayOfMonth (clamped for short months) or 'last_day'
 * - custom: every N intervalDays from anchor start_date / due_date
 */
export function isTaskDueOnDate(
  task: Pick<Task, "recurrence" | "recurrence_config" | "start_date" | "due_date" | "status" | "created_at">,
  isoDate: string,
  tz: string = DEFAULT_TIMEZONE
): boolean {
  if (task.status === "cancelled") return false;

  const target = DateTime.fromISO(isoDate, { zone: tz }).startOf("day");
  if (!target.isValid) return false;

  if (task.recurrence === "none") {
    return task.due_date === isoDate;
  }

  // Recurring tasks: anchor to start_date -> due_date -> created_at
  const anchorIso =
    task.start_date ||
    task.due_date ||
    (task.created_at ? DateTime.fromISO(task.created_at, { zone: tz }).toISODate() : null) ||
    isoDate;

  const anchor = DateTime.fromISO(anchorIso, { zone: tz }).startOf("day");
  if (anchor.isValid && target < anchor) return false;

  const targetDow = target.weekday === 7 ? 0 : target.weekday; // 0=Sun..6=Sat
  const cfg = task.recurrence_config || {};

  switch (task.recurrence) {
    case "daily":
      return true;

    case "weekly": {
      if (Array.isArray(cfg.daysOfWeek) && cfg.daysOfWeek.length > 0) {
        return cfg.daysOfWeek.includes(targetDow);
      }
      const anchorDow = anchor.isValid ? (anchor.weekday === 7 ? 0 : anchor.weekday) : 1;
      return targetDow === anchorDow;
    }

    case "monthly": {
      const daysInMonth = target.daysInMonth ?? 28;
      if (cfg.monthlyPattern === "last_day") {
        return target.day === daysInMonth;
      }
      const desiredDay =
        typeof cfg.dayOfMonth === "number" && cfg.dayOfMonth >= 1
          ? cfg.dayOfMonth
          : anchor.isValid
          ? anchor.day
          : 1;
      return target.day === Math.min(desiredDay, daysInMonth);
    }

    case "custom": {
      if (Array.isArray(cfg.daysOfWeek) && cfg.daysOfWeek.length > 0) {
        return cfg.daysOfWeek.includes(targetDow);
      }
      const interval =
        typeof cfg.intervalDays === "number" && cfg.intervalDays >= 1 ? cfg.intervalDays : 1;
      if (!anchor.isValid) return true;
      const diffDays = Math.floor(target.diff(anchor, "days").days);
      return diffDays >= 0 && diffDays % interval === 0;
    }

    default:
      return false;
  }
}

/**
 * Computes the next scheduled occurrence ISO date (YYYY-MM-DD) for a task,
 * skipping occurrence dates already recorded in `completedDates`.
 */
export function getNextOccurrenceDate(
  task: Pick<Task, "recurrence" | "recurrence_config" | "start_date" | "due_date" | "status" | "created_at">,
  fromIsoDate: string,
  tz: string = DEFAULT_TIMEZONE,
  completedDates: string[] = []
): string | null {
  if (task.status === "cancelled") return null;
  if (task.recurrence === "none") {
    return task.status === "completed" ? null : task.due_date;
  }

  const startDt = DateTime.fromISO(fromIsoDate, { zone: tz }).startOf("day");
  if (!startDt.isValid) return null;
  const doneSet = new Set(completedDates);

  for (let offset = 0; offset <= 366; offset += 1) {
    const candidateIso = startDt.plus({ days: offset }).toISODate()!;
    if (doneSet.has(candidateIso)) continue;
    if (isTaskDueOnDate(task, candidateIso, tz)) {
      return candidateIso;
    }
  }
  return null;
}
