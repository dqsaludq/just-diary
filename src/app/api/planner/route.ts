import { NextRequest, NextResponse } from "next/server";
import { DateTime } from "luxon";
import { getAuthenticatedContext } from "@/lib/supabase/server";
import { DEFAULT_TIMEZONE, getWeekdayInfo, todayIsoDate } from "@/lib/datetime";
import { isHabitDueOnDate } from "@/lib/habits/recurrence";
import { isTaskDueOnDate } from "@/lib/tasks/recurrence";
import type {
  CalendarEvent,
  Habit,
  HabitCompletion,
  Reminder,
  Task,
  TaskCompletion,
} from "@/types/database";

export async function GET(request: NextRequest) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const { data: profile } = await ctx.supabase
    .from("profiles")
    .select("timezone, primary_language")
    .eq("id", ctx.user.id)
    .maybeSingle();

  const tz = profile?.timezone || DEFAULT_TIMEZONE;
  const dateParam = request.nextUrl.searchParams.get("date") || todayIsoDate(tz);
  const mode = request.nextUrl.searchParams.get("mode") || "day";
  const dayDt = DateTime.fromISO(dateParam, { zone: tz });

  const rangeStartDt =
    mode === "month"
      ? dayDt.startOf("month").startOf("week")
      : mode === "week"
      ? dayDt.startOf("week") // Luxon startOf('week') is Monday!
      : dayDt.startOf("day");

  const rangeEndDt =
    mode === "month"
      ? dayDt.endOf("month").endOf("week")
      : mode === "week"
      ? dayDt.endOf("week") // Luxon endOf('week') is Sunday!
      : dayDt.endOf("day");

  const rangeStartIsoDate = rangeStartDt.toISODate()!;
  const rangeEndIsoDate = rangeEndDt.toISODate()!;

  const [eventsRes, tasksRes, taskCompRes, habitsRes, habitCompRes, remindersRes] =
    await Promise.all([
      ctx.supabase
        .from("calendar_events")
        .select("*")
        .eq("user_id", ctx.user.id)
        .neq("status", "cancelled")
        .gte("end_at", rangeStartDt.toISO()!)
        .lte("start_at", rangeEndDt.toISO()!)
        .order("start_at", { ascending: true }),

      ctx.supabase
        .from("tasks")
        .select("*")
        .eq("user_id", ctx.user.id)
        .neq("status", "cancelled")
        .order("due_time", { ascending: true, nullsFirst: false }),

      ctx.supabase
        .from("task_completions")
        .select("*")
        .eq("user_id", ctx.user.id)
        .gte("occurrence_date", rangeStartIsoDate)
        .lte("occurrence_date", rangeEndIsoDate),

      ctx.supabase
        .from("habits")
        .select("*")
        .eq("user_id", ctx.user.id)
        .eq("is_active", true),

      ctx.supabase
        .from("habit_completions")
        .select("*")
        .eq("user_id", ctx.user.id)
        .gte("completed_date", rangeStartIsoDate)
        .lte("completed_date", rangeEndIsoDate),

      ctx.supabase
        .from("reminders")
        .select("*")
        .eq("user_id", ctx.user.id)
        .gte("scheduled_for", rangeStartDt.toISO()!)
        .lte("scheduled_for", rangeEndDt.toISO()!)
        .neq("status", "dismissed")
        .order("scheduled_for", { ascending: true }),
    ]);

  const events = (eventsRes.data ?? []) as CalendarEvent[];
  const allTasks = (tasksRes.data ?? []) as Task[];
  const taskCompletions = (taskCompRes.data ?? []) as TaskCompletion[];
  const allHabits = (habitsRes.data ?? []) as Habit[];
  const habitCompletions = (habitCompRes.data ?? []) as HabitCompletion[];
  const reminders = (remindersRes.data ?? []) as Reminder[];

  const taskDoneSet = new Set(taskCompletions.map((c) => `${c.task_id}:${c.occurrence_date}`));
  const habitDoneSet = new Set(habitCompletions.map((c) => `${c.habit_id}:${c.completed_date}`));

  const buildDayBundle = (isoDate: string) => {
    const dayEvents = events.filter(
      (e) => DateTime.fromISO(e.start_at, { zone: tz }).toISODate() === isoDate
    );
    const dayTasks = allTasks
      .filter((t) => isTaskDueOnDate(t, isoDate, tz))
      .map((t) => ({
        ...t,
        completed_on_target_date:
          t.recurrence === "none" ? t.status === "completed" : taskDoneSet.has(`${t.id}:${isoDate}`),
      }));
    const dayHabits = allHabits
      .filter((h) => isHabitDueOnDate(h, isoDate, tz))
      .map((h) => ({
        ...h,
        completedOnDate: habitDoneSet.has(`${h.id}:${isoDate}`),
      }));
    const dayReminders = reminders.filter(
      (r) => DateTime.fromISO(r.scheduled_for, { zone: tz }).toISODate() === isoDate
    );

    const pendingCount =
      dayTasks.filter((t) => !t.completed_on_target_date).length +
      dayHabits.filter((h) => !h.completedOnDate).length;
    const completedCount =
      dayTasks.filter((t) => t.completed_on_target_date).length +
      dayHabits.filter((h) => h.completedOnDate).length;

    return {
      dateInfo: getWeekdayInfo(isoDate, tz),
      events: dayEvents,
      tasks: dayTasks,
      habits: dayHabits,
      reminders: dayReminders,
      pendingCount,
      completedCount,
    };
  };

  if (mode === "week" || mode === "month") {
    const numDays = Math.round(rangeEndDt.diff(rangeStartDt, "days").days) + 1;
    const days = Array.from({ length: numDays }, (_, i) =>
      buildDayBundle(rangeStartDt.plus({ days: i }).toISODate()!)
    );

    const futurePlans = allTasks.filter(
      (t) =>
        (t.recurrence === "none" && t.due_date && t.due_date >= todayIsoDate(tz) && t.status !== "completed") ||
        t.recurrence !== "none"
    );

    return NextResponse.json({
      mode,
      dateInfo: getWeekdayInfo(dateParam, tz),
      days,
      futurePlans,
    });
  }

  // Day view with chronological timeline
  const dayBundle = buildDayBundle(dateParam);
  type TimelineItem = {
    id: string;
    kind: "event" | "task" | "habit" | "reminder";
    title: string;
    subtitle?: string | null;
    sortTime: string;
    timeLabel: string;
    completed: boolean;
    meta: Record<string, unknown>;
  };

  const timeline: TimelineItem[] = [];
  for (const e of dayBundle.events) {
    const startDt = DateTime.fromISO(e.start_at, { zone: tz });
    timeline.push({
      id: `event-${e.id}`,
      kind: "event",
      title: e.title,
      subtitle: e.location || e.description,
      sortTime: e.is_all_day ? "00:00" : startDt.toFormat("HH:mm"),
      timeLabel: e.is_all_day ? "All Day" : startDt.toFormat("hh:mm a"),
      completed: new Date(e.end_at).getTime() < Date.now(),
      meta: { event: e },
    });
  }
  for (const t of dayBundle.tasks) {
    const hhmm = t.due_time ? t.due_time.slice(0, 5) : "23:58";
    const timeLabel = t.due_time
      ? DateTime.fromISO(`${dateParam}T${hhmm}`, { zone: tz }).toFormat("hh:mm a")
      : "Anytime";
    timeline.push({
      id: `task-${t.id}`,
      kind: "task",
      title: t.title,
      subtitle: `${t.category}${t.assigned_to_name ? ` • @${t.assigned_to_name}` : ""}${
        t.recurrence !== "none" ? ` • ${t.recurrence}` : ""
      }`,
      sortTime: hhmm,
      timeLabel,
      completed: Boolean(t.completed_on_target_date),
      meta: { task: t },
    });
  }
  for (const h of dayBundle.habits) {
    const hhmm = h.target_time ? h.target_time.slice(0, 5) : "23:59";
    const timeLabel = h.target_time
      ? DateTime.fromISO(`${dateParam}T${hhmm}`, { zone: tz }).toFormat("hh:mm a")
      : "Habit";
    timeline.push({
      id: `habit-${h.id}`,
      kind: "habit",
      title: h.title,
      subtitle: h.category,
      sortTime: hhmm,
      timeLabel,
      completed: h.completedOnDate,
      meta: { habit: h },
    });
  }
  for (const r of dayBundle.reminders) {
    const rDt = DateTime.fromISO(r.scheduled_for, { zone: tz });
    timeline.push({
      id: `rem-${r.id}`,
      kind: "reminder",
      title: r.title,
      subtitle: r.message,
      sortTime: rDt.toFormat("HH:mm"),
      timeLabel: rDt.toFormat("hh:mm a"),
      completed: r.status === "sent" || r.is_read,
      meta: { reminder: r },
    });
  }

  timeline.sort((a, b) => a.sortTime.localeCompare(b.sortTime));

  return NextResponse.json({
    mode: "day",
    dateInfo: dayBundle.dateInfo,
    events: dayBundle.events,
    tasks: dayBundle.tasks,
    habits: dayBundle.habits,
    reminders: dayBundle.reminders,
    timeline,
    counts: {
      totalActivities: timeline.length,
      completedActivities: timeline.filter((i) => i.completed).length,
      pendingActivities: timeline.filter((i) => !i.completed).length,
    },
  });
}
