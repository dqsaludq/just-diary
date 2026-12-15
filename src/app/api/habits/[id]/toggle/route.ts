import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/supabase/server";
import { habitToggleSchema } from "@/lib/validation/schemas";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = habitToggleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid habit toggle payload", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { data: habit } = await ctx.supabase
    .from("habits")
    .select("id")
    .eq("id", id)
    .eq("user_id", ctx.user.id)
    .maybeSingle();

  if (!habit) {
    return NextResponse.json({ error: "Habit not found" }, { status: 404 });
  }

  if (parsed.data.completed) {
    const { error } = await ctx.supabase.from("habit_completions").upsert(
      {
        user_id: ctx.user.id,
        habit_id: id,
        completed_date: parsed.data.completed_date,
        notes: parsed.data.notes ?? null,
      },
      { onConflict: "habit_id,completed_date" }
    );
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  } else {
    const { error } = await ctx.supabase
      .from("habit_completions")
      .delete()
      .eq("user_id", ctx.user.id)
      .eq("habit_id", id)
      .eq("completed_date", parsed.data.completed_date);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, completed: parsed.data.completed });
}
