import { NextRequest, NextResponse } from "next/server";
import { DateTime } from "luxon";
import { getAuthenticatedContext } from "@/lib/supabase/server";
import { taskCreateSchema } from "@/lib/validation/schemas";
import { DEFAULT_TIMEZONE, combineDateAndTimeToIso, todayIsoDate } from "@/lib/datetime";
import { createTaskReminders } from "@/lib/reminders/builders";
import { getNextOccurrenceDate, isTaskDueOnDate } from "@/lib/tasks/recurrence";
import type { Task, TaskCompletion } from "@/types/database";

export async function GET(request: NextRequest) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const sp = request.nextUrl.searchParams;
  const view = sp.get("view") || "today";
  const category = sp.get("category");

  const { data: profile } = await ctx.supabase
    .from("profiles")
    .select("timezone")
    .eq("id", ctx.user.id)
    .maybeSingle();

  const tz = profile?.timezone || DEFAULT_TIMEZONE;
  const todayIso = todayIsoDate(tz);
  const tomorrowIso = DateTime.fromISO(todayIso, { zone: tz }).plus({ days: 1 }).toISODate()!;
  const ninetyDaysAgoIso = DateTime.fromISO(todayIso, { zone: tz }).minus({ days: 90 }).toISODate()!;

  let query = ctx.supabase
    .from("tasks")
    .select("*")
    .eq("user_id", ctx.user.id)
    .order("due_date", { ascending: true, nullsFirst: false })
    .order("due_time", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false });

  if (category && category !== "All") {
    query = query.eq("category", category);
  }

  const [{ data, error }, { data: completions }] = await Promise.all([
    query,
    ctx.supabase
      .from("task_completions")
      .select("*")
      .eq("user_id", ctx.user.id)
      .gte("occurrence_date", ninetyDaysAgoIso)
      .order("occurrence_date", { ascending: false }),
  ]);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const completionsByTask = new Map<string, TaskCompletion[]>();
  for (const c of (completions ?? []) as TaskCompletion[]) {
    const arr = completionsByTask.get(c.task_id) ?? [];
    arr.push(c);
    completionsByTask.set(c.task_id, arr);
  }

  const targetDateForView = view === "tomorrow" ? tomorrowIso : todayIso;

  const enriched: Task[] = ((data ?? []) as Task[]).map((task) => {
    const history = completionsByTask.get(task.id) ?? [];
    const doneOnTarget =
      task.recurrence === "none"
        ? task.status === "completed"
        : history.some((c) => c.occurrence_date === targetDateForView);

    const normalizedStatus =
      task.recurrence === "none" &&
      (task.status === "pending" || task.status === "in_progress") &&
      task.due_date &&
      task.due_date < todayIso
        ? "overdue"
        : task.status;

    const nextOccurrenceDate = getNextOccurrenceDate(
      task,
      todayIso,
      tz,
      history.map((c) => c.occurrence_date)
    );

    return {
      ...task,
      status: normalizedStatus,
      completed_on_target_date: doneOnTarget,
      completion_history: history,
      next_occurrence_date: nextOccurrenceDate,
    };
  });

  let filtered = enriched;
  switch (view) {
    case "today":
      filtered = enriched.filter(
        (t) =>
          t.status !== "cancelled" &&
          (isTaskDueOnDate(t, todayIso, tz) || t.status === "overdue")
      );
      break;
    case "tomorrow":
      filtered = enriched.filter(
        (t) => t.status !== "cancelled" && isTaskDueOnDate(t, tomorrowIso, tz)
      );
      break;
    case "upcoming":
      filtered = enriched.filter(
        (t) =>
          t.status !== "cancelled" &&
          ((t.recurrence === "none" &&
            t.due_date &&
            t.due_date >= tomorrowIso &&
            t.status !== "completed") ||
            t.recurrence !== "none")
      );
      break;
    case "daily":
      filtered = enriched.filter((t) => t.recurrence === "daily" && t.status !== "cancelled");
      break;
    case "weekly":
      filtered = enriched.filter((t) => t.recurrence === "weekly" && t.status !== "cancelled");
      break;
    case "monthly":
      filtered = enriched.filter((t) => t.recurrence === "monthly" && t.status !== "cancelled");
      break;
    case "one_time":
      filtered = enriched.filter((t) => t.recurrence === "none" && t.status !== "cancelled");
      break;
    case "completed":
      filtered = enriched.filter(
        (t) =>
          t.status === "completed" ||
          (t.recurrence !== "none" && (t.completion_history?.length ?? 0) > 0)
      );
      break;
    case "overdue":
      filtered = enriched.filter((t) => t.status === "overdue");
      break;
    default:
      break;
  }

  const todayTasks = enriched.filter(
    (t) => t.status !== "cancelled" && isTaskDueOnDate(t, todayIso, tz)
  );
  const todayCompleted = todayTasks.filter((t) =>
    t.recurrence === "none"
      ? t.status === "completed"
      : (t.completion_history ?? []).some((c) => c.occurrence_date === todayIso)
  ).length;
  const dailyProgressPct =
    todayTasks.length > 0 ? Math.round((todayCompleted / todayTasks.length) * 100) : 0;

  return NextResponse.json({
    tasks: filtered,
    todayIso,
    tomorrowIso,
    dailyProgress: {
      total: todayTasks.length,
      completed: todayCompleted,
      percentage: dailyProgressPct,
    },
  });
}

export async function POST(request: NextRequest) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const body = await request.json().catch(() => null);
  const parsed = taskCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid task payload", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const [{ data: profile }, { data: notifPrefs }] = await Promise.all([
    ctx.supabase.from("profiles").select("timezone").eq("id", ctx.user.id).maybeSingle(),
    ctx.supabase
      .from("notification_preferences")
      .select("browser_push_enabled")
      .eq("user_id", ctx.user.id)
      .maybeSingle(),
  ]);

  const tz = profile?.timezone || DEFAULT_TIMEZONE;
  const startDate =
    parsed.data.start_date ??
    (parsed.data.recurrence !== "none" ? parsed.data.due_date || todayIsoDate(tz) : null);
  const dueAt =
    parsed.data.due_date && parsed.data.due_time
      ? combineDateAndTimeToIso(parsed.data.due_date, parsed.data.due_time, tz)
      : null;

  const { data: task, error } = await ctx.supabase
    .from("tasks")
    .insert({
      user_id: ctx.user.id,
      ...parsed.data,
      start_date: startDate,
      due_at: dueAt,
      completed_at: parsed.data.status === "completed" ? new Date().toISOString() : null,
    })
    .select("*")
    .single<Task>();

  if (error || !task) {
    return NextResponse.json({ error: error?.message || "Failed to create task" }, { status: 500 });
  }

  if (task.due_date && task.status !== "completed" && task.status !== "cancelled") {
    await createTaskReminders(ctx.supabase, {
      userId: ctx.user.id,
      taskId: task.id,
      title: task.title,
      dueDate: task.due_date,
      dueTime: task.due_time,
      reminderMinutes: task.reminder_minutes ?? [],
      isPreparationTask: task.is_preparation_task,
      isPayment: task.category === "Finance",
      timezone: tz,
      browserPushEnabled: notifPrefs?.browser_push_enabled ?? false,
    });
  }

  return NextResponse.json({ task }, { status: 201 });
}
