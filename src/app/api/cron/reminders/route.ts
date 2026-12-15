import { NextRequest, NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  dispatchReminderDelivery,
  generateAndQueueDailySummaries,
  queueRecurringTaskReminders,
} from "@/lib/notifications/reminder-engine";
import type { NotificationPreferences, Reminder } from "@/types/database";

async function handleCron(request: NextRequest) {
  const { cronSecret } = getServerEnv();
  if (!cronSecret) {
    return NextResponse.json(
      { error: "CRON_SECRET is not configured on the server.", configured: false },
      { status: 503 }
    );
  }

  const authHeader = request.headers.get("authorization");
  const bearer = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
  const querySecret = request.nextUrl.searchParams.get("secret");

  if (bearer !== cronSecret && querySecret !== cronSecret) {
    return NextResponse.json({ error: "Unauthorized cron invocation" }, { status: 401 });
  }

  const admin = createAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json(
      { error: "SUPABASE_SERVICE_ROLE_KEY is required for background reminder cron." },
      { status: 503 }
    );
  }

  // 1. Queue morning & evening summaries + recurring task reminders
  const summaries = await generateAndQueueDailySummaries(admin);
  const recurring = await queueRecurringTaskReminders(admin);

  // 2. Process all due pending reminders
  const nowIso = new Date().toISOString();
  const { data: dueReminders, error } = await admin
    .from("reminders")
    .select("*")
    .eq("status", "pending")
    .lte("scheduled_for", nowIso)
    .order("scheduled_for", { ascending: true })
    .limit(100);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const results = [];
  for (const reminder of (dueReminders ?? []) as Reminder[]) {
    const { data: prefs } = await admin
      .from("notification_preferences")
      .select("*")
      .eq("user_id", reminder.user_id)
      .maybeSingle<NotificationPreferences>();

    const outcome = await dispatchReminderDelivery(admin, reminder, prefs);
    results.push({ id: reminder.id, status: outcome.status, pushSucceeded: outcome.pushSucceeded });
  }

  return NextResponse.json({
    ok: true,
    processed: results.length,
    summaries,
    recurring,
    results,
    timestamp: nowIso,
  });
}

export async function GET(request: NextRequest) {
  return handleCron(request);
}

export async function POST(request: NextRequest) {
  return handleCron(request);
}
