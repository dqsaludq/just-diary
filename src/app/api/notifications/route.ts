import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedContext } from "@/lib/supabase/server";
import { reminderCreateSchema } from "@/lib/validation/schemas";

export async function GET() {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const [{ data: reminders, error }, { data: subscriptions }] = await Promise.all([
    ctx.supabase
      .from("reminders")
      .select("*")
      .eq("user_id", ctx.user.id)
      .order("scheduled_for", { ascending: false })
      .limit(100),
    ctx.supabase
      .from("push_subscriptions")
      .select("id, device_label, is_active, last_success_at, last_error, created_at")
      .eq("user_id", ctx.user.id)
      .order("created_at", { ascending: false }),
  ]);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const unreadCount = (reminders ?? []).filter(
    (r) => !r.is_read && r.status !== "dismissed" && new Date(r.scheduled_for).getTime() <= Date.now()
  ).length;

  return NextResponse.json({
    reminders: reminders ?? [],
    unreadCount,
    subscriptions: subscriptions ?? [],
  });
}

export async function POST(request: NextRequest) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const body = await request.json().catch(() => null);
  const parsed = reminderCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid reminder payload", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { data, error } = await ctx.supabase
    .from("reminders")
    .insert({
      user_id: ctx.user.id,
      ...parsed.data,
      status: "pending",
    })
    .select("*")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ reminder: data }, { status: 201 });
}

const patchBodySchema = z.object({
  id: z.string().uuid().optional(),
  action: z.enum(["mark_read", "mark_all_read", "dismiss", "snooze"]),
  snoozeMinutes: z.number().int().min(5).max(1440).optional(),
});

export async function PATCH(request: NextRequest) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const body = await request.json().catch(() => null);
  const parsed = patchBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid notification action" }, { status: 400 });
  }

  const { id, action, snoozeMinutes } = parsed.data;

  if (action === "mark_all_read") {
    await ctx.supabase
      .from("reminders")
      .update({ is_read: true })
      .eq("user_id", ctx.user.id)
      .eq("is_read", false);
    return NextResponse.json({ ok: true });
  }

  if (!id) {
    return NextResponse.json({ error: "Reminder id required" }, { status: 400 });
  }

  if (action === "mark_read") {
    await ctx.supabase
      .from("reminders")
      .update({ is_read: true })
      .eq("id", id)
      .eq("user_id", ctx.user.id);
  } else if (action === "dismiss") {
    await ctx.supabase
      .from("reminders")
      .update({ status: "dismissed", is_read: true })
      .eq("id", id)
      .eq("user_id", ctx.user.id);
  } else if (action === "snooze") {
    const nextTime = new Date(Date.now() + (snoozeMinutes ?? 15) * 60_000).toISOString();
    await ctx.supabase
      .from("reminders")
      .update({ status: "pending", scheduled_for: nextTime, is_read: false })
      .eq("id", id)
      .eq("user_id", ctx.user.id);
  }

  return NextResponse.json({ ok: true });
}
