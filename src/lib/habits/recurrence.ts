import { DateTime } from "luxon";
import { DEFAULT_TIMEZONE } from "@/lib/datetime";
import type { Habit } from "@/types/database";

export function isHabitDueOnDate(
  habit: Pick<
    Habit,
    "frequency" | "recurrence_type" | "days_of_week" | "day_of_month" | "interval_days" | "start_date" | "is_active"
  >,
  isoDate: string,
  tz: string = DEFAULT_TIMEZONE
): boolean {
  if (!habit.is_active) return false;

  const target = DateTime.fromISO(isoDate, { zone: tz }).startOf("day");
  const start = DateTime.fromISO(habit.start_date, { zone: tz }).startOf("day");
  if (!target.isValid) return false;
  if (start.isValid && target < start) return false;

  const targetDow = target.weekday === 7 ? 0 : target.weekday; // 0=Sun..6=Sat

  switch (habit.recurrence_type) {
    case "every_day":
      return true;

    case "selected_days":
      return Array.isArray(habit.days_of_week) && habit.days_of_week.includes(targetDow);

    case "every_week": {
      if (Array.isArray(habit.days_of_week) && habit.days_of_week.length > 0) {
        return habit.days_of_week.includes(targetDow);
      }
      const startDow = start.isValid ? (start.weekday === 7 ? 0 : start.weekday) : 0;
      return targetDow === startDow;
    }

    case "every_month": {
      const desiredDay = habit.day_of_month ?? (start.isValid ? start.day : 1);
      const daysInMonth = target.daysInMonth ?? 28;
      const effectiveDay = Math.min(desiredDay, daysInMonth);
      return target.day === effectiveDay;
    }

    case "custom_interval": {
      const interval = Math.max(1, habit.interval_days ?? 1);
      if (!start.isValid) return true;
      const diffDays = Math.floor(target.diff(start, "days").days);
      return diffDays >= 0 && diffDays % interval === 0;
    }

    default:
      return habit.frequency === "daily";
  }
}

export interface HabitStats {
  currentStreak: number;
  bestStreak: number;
  completedToday: boolean;
  dueToday: boolean;
  dueCount30Days: number;
  completedCount30Days: number;
  missedCount30Days: number;
  adherenceRate30Days: number;
}

export function computeHabitStats(
  habit: Habit,
  completedIsoDates: string[],
  referenceIsoDate: string,
  tz: string = DEFAULT_TIMEZONE
): HabitStats {
  const completedSet = new Set(completedIsoDates);
  const ref = DateTime.fromISO(referenceIsoDate, { zone: tz }).startOf("day");
  const start = DateTime.fromISO(habit.start_date, { zone: tz }).startOf("day");

  const dueToday = isHabitDueOnDate(habit, referenceIsoDate, tz);
  const completedToday = completedSet.has(referenceIsoDate);

  // Compute 30-day window stats
  let dueCount30Days = 0;
  let completedCount30Days = 0;
  for (let i = 0; i < 30; i++) {
    const dayIso = ref.minus({ days: i }).toISODate()!;
    if (isHabitDueOnDate(habit, dayIso, tz)) {
      dueCount30Days++;
      if (completedSet.has(dayIso)) {
        completedCount30Days++;
      }
    }
  }

  // Missed count excludes today if today isn't over yet and not completed
  let missedCount30Days = 0;
  for (let i = 1; i < 30; i++) {
    const dayIso = ref.minus({ days: i }).toISODate()!;
    if (isHabitDueOnDate(habit, dayIso, tz) && !completedSet.has(dayIso)) {
      missedCount30Days++;
    }
  }

  const adherenceRate30Days =
    dueCount30Days > 0 ? Math.round((completedCount30Days / dueCount30Days) * 100) : 0;

  // Walk backwards up to 365 days to compute currentStreak over due occurrences
  let currentStreak = 0;
  for (let i = 0; i < 365; i++) {
    const d = ref.minus({ days: i });
    if (start.isValid && d < start) break;
    const dayIso = d.toISODate()!;
    if (!isHabitDueOnDate(habit, dayIso, tz)) continue;

    if (completedSet.has(dayIso)) {
      currentStreak++;
    } else if (i === 0) {
      // Today is due and not checked off yet — do not break streak carried from previous due occurrence
      continue;
    } else {
      break;
    }
  }

  // Compute bestStreak over last 365 days or since start_date
  let bestStreak = currentStreak;
  let running = 0;
  const maxSpan = start.isValid
    ? Math.min(365, Math.max(1, Math.ceil(ref.diff(start, "days").days) + 1))
    : 365;

  for (let i = maxSpan - 1; i >= 0; i--) {
    const dayIso = ref.minus({ days: i }).toISODate()!;
    if (!isHabitDueOnDate(habit, dayIso, tz)) continue;
    if (completedSet.has(dayIso)) {
      running++;
      if (running > bestStreak) bestStreak = running;
    } else {
      running = 0;
    }
  }

  return {
    currentStreak,
    bestStreak,
    completedToday,
    dueToday,
    dueCount30Days,
    completedCount30Days,
    missedCount30Days,
    adherenceRate30Days,
  };
}
