import { NextRequest, NextResponse } from "next/server";
import { DateTime } from "luxon";
import { getAuthenticatedContext } from "@/lib/supabase/server";
import { DEFAULT_TIMEZONE, todayIsoDate } from "@/lib/datetime";
import { computeHabitStats, isHabitDueOnDate } from "@/lib/habits/recurrence";
import type { CalendarEvent, Habit, HabitCompletion, Task } from "@/types/database";

export async function GET(request: NextRequest) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const { data: profile } = await ctx.supabase
    .from("profiles")
    .select("timezone")
    .eq("id", ctx.user.id)
    .maybeSingle();

  const tz = profile?.timezone || DEFAULT_TIMEZONE;
  const todayIso = todayIsoDate(tz);
  const now = DateTime.fromISO(todayIso, { zone: tz });

  const sp = request.nextUrl.searchParams;
  const fromParam = sp.get("from") || now.minus({ days: 29 }).toISODate()!;
  const toParam = sp.get("to") || todayIso;

  const fromDt = DateTime.fromISO(fromParam, { zone: tz }).startOf("day");
  const toDt = DateTime.fromISO(toParam, { zone: tz }).endOf("day");
  const heatmapStartIso = now.minus({ days: 89 }).toISODate()!;

  const [{ data: tasks }, { data: events }, { data: habits }, { data: completions }, { data: diary }] =
    await Promise.all([
      ctx.supabase.from("tasks").select("*").eq("user_id", ctx.user.id),
      ctx.supabase
        .from("calendar_events")
        .select("*")
        .eq("user_id", ctx.user.id)
        .neq("status", "cancelled"),
      ctx.supabase.from("habits").select("*").eq("user_id", ctx.user.id).eq("is_active", true),
      ctx.supabase
        .from("habit_completions")
        .select("*")
        .eq("user_id", ctx.user.id)
        .gte("completed_date", heatmapStartIso),
      ctx.supabase
        .from("diary_entries")
        .select("id, entry_date")
        .eq("user_id", ctx.user.id)
        .gte("entry_date", heatmapStartIso),
    ]);

  const allTasks = (tasks ?? []) as Task[];
  const allEvents = (events ?? []) as CalendarEvent[];
  const allHabits = (habits ?? []) as Habit[];
  const allCompletions = (completions ?? []) as HabitCompletion[];

  const tasksToday = allTasks.filter((t) => t.due_date === todayIso && t.status !== "cancelled");
  const dailyTaskCompletionRate =
    tasksToday.length > 0
      ? Math.round((tasksToday.filter((t) => t.status === "completed").length / tasksToday.length) * 100)
      : 0;

  const weekStartIso = now.minus({ days: 6 }).toISODate()!;
  const tasksWeek = allTasks.filter(
    (t) => t.due_date && t.due_date >= weekStartIso && t.due_date <= todayIso && t.status !== "cancelled"
  );
  const weeklyTaskCompletionRate =
    tasksWeek.length > 0
      ? Math.round((tasksWeek.filter((t) => t.status === "completed").length / tasksWeek.length) * 100)
      : 0;

  const rangeTasks = allTasks.filter(
    (t) => t.due_date && t.due_date >= fromParam && t.due_date <= toParam && t.status !== "cancelled"
  );
  const rangeCompletedTasks = rangeTasks.filter((t) => t.status === "completed").length;
  const monthlyProductivity =
    rangeTasks.length > 0 ? Math.round((rangeCompletedTasks / rangeTasks.length) * 100) : 0;

  const missedTasks = allTasks.filter(
    (t) =>
      (t.status === "pending" || t.status === "in_progress" || t.status === "overdue") &&
      t.due_date &&
      t.due_date < todayIso
  ).length;

  const completedMeetings = allEvents.filter(
    (e) =>
      (e.event_type === "meeting" || e.event_type === "appointment") &&
      e.end_at <= new Date().toISOString() &&
      e.start_at >= fromDt.toISO()! &&
      e.start_at <= toDt.toISO()!
  ).length;

  const upcomingDeadlines = allTasks.filter(
    (t) =>
      t.due_date &&
      t.due_date >= todayIso &&
      t.due_date <= now.plus({ days: 7 }).toISODate()! &&
      t.status !== "completed" &&
      t.status !== "cancelled"
  ).length;

  // Habit metrics & streaks
  const compByHabit = new Map<string, string[]>();
  for (const c of allCompletions) {
    const arr = compByHabit.get(c.habit_id) ?? [];
    arr.push(c.completed_date);
    compByHabit.set(c.habit_id, arr);
  }

  let totalDue = 0;
  let totalDone = 0;
  let bestCurrentHabitStreak = 0;
  for (const h of allHabits) {
    const dates = compByHabit.get(h.id) ?? [];
    const st = computeHabitStats(h, dates, todayIso, tz);
    totalDue += st.dueCount30Days;
    totalDone += st.completedCount30Days;
    if (st.currentStreak > bestCurrentHabitStreak) {
      bestCurrentHabitStreak = st.currentStreak;
    }
  }
  const habitCompletionPercentage = totalDue > 0 ? Math.round((totalDone / totalDue) * 100) : 0;

  // Daily trend chart for selected date range (capped to 31 bars)
  const spanDays = Math.min(31, Math.max(1, Math.round(toDt.diff(fromDt, "days").days) + 1));
  const dailySeries: Array<{
    date: string;
    tasksCompleted: number;
    tasksTotal: number;
    habitsCompleted: number;
    habitsDue: number;
  }> = [];

  for (let i = spanDays - 1; i >= 0; i--) {
    const dIso = toDt.minus({ days: i }).toISODate()!;
    const dayTasks = allTasks.filter((t) => t.due_date === dIso && t.status !== "cancelled");
    const dayHabitsDue = allHabits.filter((h) => isHabitDueOnDate(h, dIso, tz)).length;
    const dayHabitsDone = allCompletions.filter((c) => c.completed_date === dIso).length;

    dailySeries.push({
      date: dIso,
      tasksCompleted: dayTasks.filter((t) => t.status === "completed").length,
      tasksTotal: dayTasks.length,
      habitsCompleted: dayHabitsDone,
      habitsDue: dayHabitsDue,
    });
  }

  // 90-day activity heatmap
  const heatmap: Array<{ date: string; count: number }> = [];
  const diaryCounts = new Map<string, number>();
  for (const d of diary ?? []) {
    diaryCounts.set(d.entry_date, (diaryCounts.get(d.entry_date) ?? 0) + 1);
  }
  for (let i = 89; i >= 0; i--) {
    const dIso = now.minus({ days: i }).toISODate()!;
    const taskDoneCount = allTasks.filter(
      (t) => t.status === "completed" && t.completed_at?.slice(0, 10) === dIso
    ).length;
    const habitDoneCount = allCompletions.filter((c) => c.completed_date === dIso).length;
    const diaryCount = diaryCounts.get(dIso) ?? 0;
    heatmap.push({
      date: dIso,
      count: taskDoneCount + habitDoneCount + diaryCount,
    });
  }

  return NextResponse.json({
    range: { from: fromParam, to: toParam },
    summary: {
      dailyTaskCompletionRate,
      weeklyTaskCompletionRate,
      monthlyProductivity,
      habitCompletionPercentage,
      currentHabitStreak: bestCurrentHabitStreak,
      missedTasks,
      completedMeetings,
      upcomingDeadlines,
    },
    dailySeries,
    heatmap,
  });
}
