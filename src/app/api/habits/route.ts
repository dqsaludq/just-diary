import { NextRequest, NextResponse } from "next/server";
import { DateTime } from "luxon";
import { getAuthenticatedContext } from "@/lib/supabase/server";
import { habitCreateSchema } from "@/lib/validation/schemas";
import { DEFAULT_TIMEZONE, todayIsoDate } from "@/lib/datetime";
import { computeHabitStats } from "@/lib/habits/recurrence";
import type { Habit, HabitCompletion } from "@/types/database";

export async function GET() {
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
  const yearAgoIso = DateTime.fromISO(todayIso, { zone: tz }).minus({ days: 365 }).toISODate()!;

  const [{ data: habits, error }, { data: completions }] = await Promise.all([
    ctx.supabase
      .from("habits")
      .select("*")
      .eq("user_id", ctx.user.id)
      .order("created_at", { ascending: false }),
    ctx.supabase
      .from("habit_completions")
      .select("*")
      .eq("user_id", ctx.user.id)
      .gte("completed_date", yearAgoIso),
  ]);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const byHabit = new Map<string, string[]>();
  for (const c of (completions ?? []) as HabitCompletion[]) {
    const arr = byHabit.get(c.habit_id) ?? [];
    arr.push(c.completed_date);
    byHabit.set(c.habit_id, arr);
  }

  const enriched = ((habits ?? []) as Habit[]).map((habit) => {
    const completedDates = byHabit.get(habit.id) ?? [];
    return {
      ...habit,
      completedDates,
      stats: computeHabitStats(habit, completedDates, todayIso, tz),
    };
  });

  return NextResponse.json({ habits: enriched, todayIso });
}

export async function POST(request: NextRequest) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const body = await request.json().catch(() => null);
  const parsed = habitCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid habit payload", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { data: profile } = await ctx.supabase
    .from("profiles")
    .select("timezone")
    .eq("id", ctx.user.id)
    .maybeSingle();

  const tz = profile?.timezone || DEFAULT_TIMEZONE;
  const startDate = parsed.data.start_date || todayIsoDate(tz);

  const { data: habit, error } = await ctx.supabase
    .from("habits")
    .insert({
      user_id: ctx.user.id,
      ...parsed.data,
      start_date: startDate,
    })
    .select("*")
    .single<Habit>();

  if (error || !habit) {
    return NextResponse.json({ error: error?.message || "Failed to create habit" }, { status: 500 });
  }

  return NextResponse.json({ habit }, { status: 201 });
}
