import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/supabase/server";
import { diaryCreateSchema } from "@/lib/validation/schemas";
import { DEFAULT_TIMEZONE, todayIsoDate } from "@/lib/datetime";
import { isDiaryDateAllowed, isTaskDueOnDate } from "@/lib/tasks/recurrence";
import { isHabitDueOnDate } from "@/lib/habits/recurrence";
import type { DiaryAttachment, Habit, HabitCompletion, Task, TaskCompletion } from "@/types/database";

export async function GET(request: NextRequest) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const sp = request.nextUrl.searchParams;
  const q = sp.get("q")?.trim();
  const category = sp.get("category")?.trim();
  const date = sp.get("date")?.trim();
  const from = sp.get("from")?.trim();
  const to = sp.get("to")?.trim();

  const { data: profile } = await ctx.supabase
    .from("profiles")
    .select("timezone")
    .eq("id", ctx.user.id)
    .maybeSingle();

  const tz = profile?.timezone || DEFAULT_TIMEZONE;
  const todayIso = todayIsoDate(tz);

  let query = ctx.supabase
    .from("diary_entries")
    .select("*, voice_recording:voice_recordings(*), attachments:diary_attachments(*)")
    .eq("user_id", ctx.user.id)
    .order("entry_date", { ascending: false })
    .order("recorded_at", { ascending: false })
    .limit(200);

  if (category && category !== "All") {
    query = query.eq("category", category);
  }
  if (date) {
    query = query.eq("entry_date", date);
  } else {
    if (from) query = query.gte("entry_date", from);
    if (to) query = query.lte("entry_date", to);
  }
  if (q) {
    query = query.or(`title.ilike.%${q}%,content.ilike.%${q}%,summary.ilike.%${q}%`);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const entries = data ?? [];
  const entryIds = entries.map((e) => e.id);

  // Fetch linked tasks for these diary entries
  const relatedByDiary = new Map<string, Task[]>();
  if (entryIds.length > 0) {
    const { data: relatedTasks } = await ctx.supabase
      .from("tasks")
      .select("*")
      .eq("user_id", ctx.user.id)
      .in("source_diary_id", entryIds);

    for (const t of (relatedTasks ?? []) as Task[]) {
      if (!t.source_diary_id) continue;
      const list = relatedByDiary.get(t.source_diary_id) ?? [];
      list.push(t);
      relatedByDiary.set(t.source_diary_id, list);
    }
  }

  // Generate signed URLs for diary attachments
  const enrichedEntries = await Promise.all(
    entries.map(async (entry) => {
      const rawAtts = (entry.attachments ?? []) as DiaryAttachment[];
      const attachmentsWithUrls = await Promise.all(
        rawAtts.map(async (att) => {
          const { data: signed } = await ctx.supabase.storage
            .from("diary-attachments")
            .createSignedUrl(att.storage_path, 3600);
          return { ...att, signed_url: signed?.signedUrl ?? null };
        })
      );

      return {
        ...entry,
        attachments: attachmentsWithUrls,
        related_tasks: relatedByDiary.get(entry.id) ?? [],
      };
    })
  );

  // Daily completion summary for target date (default today)
  const targetDate = date || todayIso;
  const [{ data: allTasks }, { data: taskCompletions }, { data: habits }, { data: habitCompletions }] =
    await Promise.all([
      ctx.supabase.from("tasks").select("*").eq("user_id", ctx.user.id).neq("status", "cancelled"),
      ctx.supabase
        .from("task_completions")
        .select("*")
        .eq("user_id", ctx.user.id)
        .eq("occurrence_date", targetDate),
      ctx.supabase.from("habits").select("*").eq("user_id", ctx.user.id).eq("is_active", true),
      ctx.supabase
        .from("habit_completions")
        .select("*")
        .eq("user_id", ctx.user.id)
        .eq("completed_date", targetDate),
    ]);

  const completedTaskIds = new Set(
    ((taskCompletions ?? []) as TaskCompletion[]).map((c) => c.task_id)
  );
  const dueTasksForDate = ((allTasks ?? []) as Task[]).filter((t) =>
    isTaskDueOnDate(t, targetDate, tz)
  );
  const completedTasksCount = dueTasksForDate.filter((t) =>
    t.recurrence === "none" ? t.status === "completed" : completedTaskIds.has(t.id)
  ).length;

  const completedHabitIds = new Set(
    ((habitCompletions ?? []) as HabitCompletion[]).map((c) => c.habit_id)
  );
  const dueHabitsForDate = ((habits ?? []) as Habit[]).filter((h) =>
    isHabitDueOnDate(h, targetDate, tz)
  );
  const completedHabitsCount = dueHabitsForDate.filter((h) => completedHabitIds.has(h.id)).length;

  return NextResponse.json({
    entries: enrichedEntries,
    todayIso,
    targetDate,
    dailySummary: {
      diaryCount: enrichedEntries.filter((e) => e.entry_date === targetDate).length,
      tasksTotal: dueTasksForDate.length,
      tasksCompleted: completedTasksCount,
      habitsTotal: dueHabitsForDate.length,
      habitsCompleted: completedHabitsCount,
    },
  });
}

export async function POST(request: NextRequest) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const body = await request.json().catch(() => null);
  const parsed = diaryCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid diary payload", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { data: profile } = await ctx.supabase
    .from("profiles")
    .select("timezone")
    .eq("id", ctx.user.id)
    .maybeSingle();

  const tz = profile?.timezone || DEFAULT_TIMEZONE;
  const entryDate = parsed.data.entry_date || todayIsoDate(tz);

  // Enforce strict Diary Date Rule (no future diary entries!)
  const dateCheck = isDiaryDateAllowed(entryDate, tz);
  if (!dateCheck.allowed) {
    return NextResponse.json({ error: dateCheck.reason, code: "FUTURE_DIARY_FORBIDDEN" }, { status: 400 });
  }

  const { data, error } = await ctx.supabase
    .from("diary_entries")
    .insert({
      user_id: ctx.user.id,
      ...parsed.data,
      entry_date: entryDate,
    })
    .select("*, voice_recording:voice_recordings(*), attachments:diary_attachments(*)")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  await ctx.supabase.from("activity_logs").insert({
    user_id: ctx.user.id,
    action: "diary_created",
    entity_type: "diary_entry",
    entity_id: data.id,
    summary: data.title || data.content.slice(0, 60),
  });

  return NextResponse.json({ entry: { ...data, related_tasks: [] } }, { status: 201 });
}
