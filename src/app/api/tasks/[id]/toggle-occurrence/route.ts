import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/supabase/server";
import { taskOccurrenceToggleSchema } from "@/lib/validation/schemas";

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
  const parsed = taskOccurrenceToggleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid occurrence toggle payload", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { data: task } = await ctx.supabase
    .from("tasks")
    .select("id, recurrence")
    .eq("id", id)
    .eq("user_id", ctx.user.id)
    .maybeSingle();

  if (!task) {
    return NextResponse.json({ error: "Task not found" }, { status: 404 });
  }

  if (task.recurrence === "none") {
    const nextStatus = parsed.data.completed ? "completed" : "pending";
    const { error } = await ctx.supabase
      .from("tasks")
      .update({
        status: nextStatus,
        completed_at: parsed.data.completed ? new Date().toISOString() : null,
      })
      .eq("id", id)
      .eq("user_id", ctx.user.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, completed: parsed.data.completed, recurring: false });
  }

  // Recurring task: record ONLY this occurrence_date in task_completions; never complete future occurrences or clone task rows!
  if (parsed.data.completed) {
    const { error } = await ctx.supabase.from("task_completions").upsert(
      {
        user_id: ctx.user.id,
        task_id: id,
        occurrence_date: parsed.data.occurrence_date,
        notes: parsed.data.notes ?? null,
      },
      { onConflict: "task_id,occurrence_date" }
    );
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  } else {
    const { error } = await ctx.supabase
      .from("task_completions")
      .delete()
      .eq("user_id", ctx.user.id)
      .eq("task_id", id)
      .eq("occurrence_date", parsed.data.occurrence_date);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    completed: parsed.data.completed,
    occurrence_date: parsed.data.occurrence_date,
    recurring: true,
  });
}
