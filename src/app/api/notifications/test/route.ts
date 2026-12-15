import { NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { dispatchReminderDelivery } from "@/lib/notifications/reminder-engine";
import type { NotificationPreferences, Reminder } from "@/types/database";

export async function POST() {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const { data: reminder, error } = await ctx.supabase
    .from("reminders")
    .insert({
      user_id: ctx.user.id,
      title: "Just Diary Test Reminder / ടെസ്റ്റ് റിമൈൻഡർ",
      message: "Your notification and reminder pipeline is working.",
      reminder_type: "custom",
      scheduled_for: new Date().toISOString(),
      timezone: "Asia/Kolkata",
      channels: ["in_app", "push"],
      status: "pending",
    })
    .select("*")
    .single<Reminder>();

  if (error || !reminder) {
    return NextResponse.json({ error: error?.message || "Failed to queue test reminder" }, { status: 500 });
  }

  const { data: prefs } = await ctx.supabase
    .from("notification_preferences")
    .select("*")
    .eq("user_id", ctx.user.id)
    .maybeSingle<NotificationPreferences>();

  const dbClient = createAdminSupabaseClient() ?? ctx.supabase;
  const outcome = await dispatchReminderDelivery(dbClient, reminder, prefs);

  return NextResponse.json({
    reminderId: reminder.id,
    deliveryConfirmed: outcome.pushSucceeded > 0 || outcome.inAppRecorded,
    outcome,
  });
}
