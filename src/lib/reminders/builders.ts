import type { SupabaseClient } from "@supabase/supabase-js";
import { DateTime } from "luxon";
import { DEFAULT_TIMEZONE, formatDDMMYYYY, formatTime12h } from "@/lib/datetime";

export async function createEventReminders(
  supabase: SupabaseClient,
  params: {
    userId: string;
    eventId: string;
    title: string;
    startAtIso: string;
    isAllDay: boolean;
    reminderMinutes: number[];
    timezone?: string;
    browserPushEnabled?: boolean;
  }
): Promise<number> {
  if (!params.reminderMinutes || params.reminderMinutes.length === 0) return 0;
  const tz = params.timezone || DEFAULT_TIMEZONE;
  const startDt = DateTime.fromISO(params.startAtIso, { zone: tz });
  if (!startDt.isValid) return 0;

  const baseDt = params.isAllDay
    ? startDt.set({ hour: 8, minute: 0, second: 0, millisecond: 0 })
    : startDt;

  const channels = ["in_app", ...(params.browserPushEnabled ? ["push"] : [])];
  const uniqueMinutes = [...new Set(params.reminderMinutes)].filter((m) => m >= 0);

  const rows = uniqueMinutes
    .map((mins) => {
      const scheduled = baseDt.minus({ minutes: mins });
      if (scheduled.toMillis() < Date.now() - 5 * 60_000) {
        return null;
      }
      return {
        user_id: params.userId,
        title: `Reminder: ${params.title}`,
        message:
          mins >= 60
            ? `${params.title} starts in ${Math.round(mins / 60)} hour(s) (${formatDDMMYYYY(
                baseDt.toISO()!,
                tz
              )}${params.isAllDay ? "" : ` ${formatTime12h(baseDt.toISO()!, tz)}`}).`
            : `${params.title} starts in ${mins} minutes.`,
        reminder_type: "meeting" as const,
        scheduled_for: scheduled.toISO()!,
        timezone: tz,
        channels,
        status: "pending" as const,
        related_event_id: params.eventId,
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  if (rows.length === 0) return 0;
  const { error } = await supabase.from("reminders").insert(rows);
  return error ? 0 : rows.length;
}

export async function createTaskReminders(
  supabase: SupabaseClient,
  params: {
    userId: string;
    taskId: string;
    title: string;
    dueDate: string | null;
    dueTime: string | null;
    reminderMinutes: number[];
    isPreparationTask?: boolean;
    isPayment?: boolean;
    timezone?: string;
    browserPushEnabled?: boolean;
  }
): Promise<number> {
  if (!params.dueDate) return 0;
  const tz = params.timezone || DEFAULT_TIMEZONE;
  const timeStr = params.dueTime ? params.dueTime.slice(0, 5) : "09:00";
  const dueDt = DateTime.fromISO(`${params.dueDate}T${timeStr}`, { zone: tz });
  if (!dueDt.isValid) return 0;

  const minsList =
    params.reminderMinutes && params.reminderMinutes.length > 0
      ? [...new Set(params.reminderMinutes)]
      : [60];

  const channels = ["in_app", ...(params.browserPushEnabled ? ["push"] : [])];
  const reminderType = params.isPreparationTask
    ? ("preparation" as const)
    : params.isPayment
    ? ("payment" as const)
    : ("task" as const);

  const rows = minsList
    .map((mins) => {
      const scheduled = dueDt.minus({ minutes: mins });
      if (scheduled.toMillis() < Date.now() - 5 * 60_000) return null;
      return {
        user_id: params.userId,
        title: params.isPreparationTask
          ? `Prep Reminder: ${params.title}`
          : `Task Reminder: ${params.title}`,
        message: `${params.title} — due ${formatDDMMYYYY(params.dueDate!, tz)}${
          params.dueTime ? ` at ${formatTime12h(params.dueTime, tz)}` : ""
        }.`,
        reminder_type: reminderType,
        scheduled_for: scheduled.toISO()!,
        timezone: tz,
        channels,
        status: "pending" as const,
        related_task_id: params.taskId,
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  if (rows.length === 0) return 0;
  const { error } = await supabase.from("reminders").insert(rows);
  return error ? 0 : rows.length;
}
