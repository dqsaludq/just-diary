import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/supabase/server";
import { calendarEventCreateSchema } from "@/lib/validation/schemas";
import { DEFAULT_TIMEZONE } from "@/lib/datetime";
import { createEventReminders } from "@/lib/reminders/builders";
import { pushLocalEventToGoogle } from "@/lib/google/calendar";
import type { CalendarEvent } from "@/types/database";

export async function GET(request: NextRequest) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const sp = request.nextUrl.searchParams;
  const from = sp.get("from");
  const to = sp.get("to");

  let query = ctx.supabase
    .from("calendar_events")
    .select("*")
    .eq("user_id", ctx.user.id)
    .neq("status", "cancelled")
    .order("start_at", { ascending: true });

  if (from) query = query.gte("end_at", from);
  if (to) query = query.lte("start_at", to);

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ events: data ?? [] });
}

export async function POST(request: NextRequest) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const body = await request.json().catch(() => null);
  const parsed = calendarEventCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid event payload", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const [{ data: profile }, { data: notifPrefs }] = await Promise.all([
    ctx.supabase
      .from("profiles")
      .select("timezone, ai_auto_sync_calendar, default_meeting_reminder_minutes")
      .eq("id", ctx.user.id)
      .maybeSingle(),
    ctx.supabase
      .from("notification_preferences")
      .select("browser_push_enabled")
      .eq("user_id", ctx.user.id)
      .maybeSingle(),
  ]);

  const tz = parsed.data.timezone || profile?.timezone || DEFAULT_TIMEZONE;
  const reminderMinutes =
    parsed.data.reminder_minutes && parsed.data.reminder_minutes.length > 0
      ? parsed.data.reminder_minutes
      : [profile?.default_meeting_reminder_minutes ?? 60];

  const wantsGoogleSync =
    parsed.data.sync_to_google ?? profile?.ai_auto_sync_calendar ?? true;

  const { sync_to_google: _ignore, ...eventPayload } = parsed.data;
  void _ignore;

  const { data: eventRow, error } = await ctx.supabase
    .from("calendar_events")
    .insert({
      user_id: ctx.user.id,
      ...eventPayload,
      timezone: tz,
      reminder_minutes: reminderMinutes,
      source: "app",
      sync_status: wantsGoogleSync ? "pending_push" : "local_only",
    })
    .select("*")
    .single<CalendarEvent>();

  if (error || !eventRow) {
    return NextResponse.json({ error: error?.message || "Failed to create event" }, { status: 500 });
  }

  await createEventReminders(ctx.supabase, {
    userId: ctx.user.id,
    eventId: eventRow.id,
    title: eventRow.title,
    startAtIso: eventRow.start_at,
    isAllDay: eventRow.is_all_day,
    reminderMinutes,
    timezone: tz,
    browserPushEnabled: notifPrefs?.browser_push_enabled ?? false,
  });

  let googleSync: { synced: boolean; googleEventId?: string; reason?: string } = {
    synced: false,
  };
  if (wantsGoogleSync) {
    googleSync = await pushLocalEventToGoogle(ctx.supabase, ctx.user.id, eventRow);
  }

  return NextResponse.json({ event: eventRow, googleSync }, { status: 201 });
}
