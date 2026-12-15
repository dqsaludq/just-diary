import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/supabase/server";
import { taskUpdateSchema } from "@/lib/validation/schemas";
import { DEFAULT_TIMEZONE, combineDateAndTimeToIso, todayIsoDate } from "@/lib/datetime";
import type { Task } from "@/types/database";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = taskUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid task update", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { data: existing } = await ctx.supabase
    .from("tasks")
    .select("*")
    .eq("id", id)
    .eq("user_id", ctx.user.id)
    .maybeSingle<Task>();

  if (!existing) {
    return NextResponse.json({ error: "Task not found" }, { status: 404 });
  }

  const { data: profile } = await ctx.supabase
    .from("profiles")
    .select("timezone")
    .eq("id", ctx.user.id)
    .maybeSingle();

  const tz = profile?.timezone || DEFAULT_TIMEZONE;

  // If caller sends status="completed" on a recurring task, record today's occurrence in task_completions instead of permanently closing all future occurrences
  if (
    existing.recurrence !== "none" &&
    parsed.data.status === "completed" &&
    existing.status !== "completed"
  ) {
    const todayIso = todayIsoDate(tz);
    await ctx.supabase.from("task_completions").upsert(
      {
        user_id: ctx.user.id,
        task_id: id,
        occurrence_date: todayIso,
      },
      { onConflict: "task_id,occurrence_date" }
    );
    return NextResponse.json({
      task: { ...existing, completed_on_target_date: true },
      occurrenceCompleted: todayIso,
    });
  }

  const nextDueDate = parsed.data.due_date !== undefined ? parsed.data.due_date : existing.due_date;
  const nextDueTime = parsed.data.due_time !== undefined ? parsed.data.due_time : existing.due_time;
  const nextDueAt =
    nextDueDate && nextDueTime ? combineDateAndTimeToIso(nextDueDate, nextDueTime, tz) : null;

  const patch: Record<string, unknown> = {
    ...parsed.data,
    due_at: nextDueAt,
  };

  if (parsed.data.status === "completed" && existing.status !== "completed") {
    patch.completed_at = new Date().toISOString();
  } else if (parsed.data.status && parsed.data.status !== "completed") {
    patch.completed_at = null;
  }

  const { data: updated, error } = await ctx.supabase
    .from("tasks")
    .update(patch)
    .eq("id", id)
    .eq("user_id", ctx.user.id)
    .select("*")
    .single<Task>();

  if (error || !updated) {
    return NextResponse.json({ error: error?.message || "Failed to update task" }, { status: 500 });
  }

  return NextResponse.json({ task: updated });
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const { id } = await context.params;
  const { error } = await ctx.supabase
    .from("tasks")
    .delete()
    .eq("id", id)
    .eq("user_id", ctx.user.id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ deleted: true });
}
