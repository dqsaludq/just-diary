import webpush from "web-push";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DateTime } from "luxon";
import { getServerEnv } from "@/lib/env";
import {
  DEFAULT_TIMEZONE,
  combineDateAndTimeToIso,
  formatDDMMYYYY,
  formatTime12h,
} from "@/lib/datetime";
import { isTaskDueOnDate } from "@/lib/tasks/recurrence";
import type {
  NotificationPreferences,
  PushSubscriptionRecord,
  Reminder,
  Task,
} from "@/types/database";

let vapidConfigured = false;

export function ensureWebPushConfigured(): boolean {
  const env = getServerEnv();
  if (!env.vapidPublicKey || !env.vapidPrivateKey) {
    return false;
  }
  if (!vapidConfigured) {
    webpush.setVapidDetails(env.vapidSubject, env.vapidPublicKey, env.vapidPrivateKey);
    vapidConfigured = true;
  }
  return true;
}

export interface DeliveryOutcome {
  inAppRecorded: boolean;
  pushConfigured: boolean;
  pushAttempted: number;
  pushSucceeded: number;
  pushFailed: number;
  status: "sent" | "partial" | "failed";
  errors: string[];
}

/**
 * Dispatches Web Push to all active devices for a user and records exact verified results.
 * Never claims push delivery succeeded unless web-push returns a 2xx response.
 */
export async function dispatchReminderDelivery(
  adminSupabase: SupabaseClient,
  reminder: Reminder,
  prefs: NotificationPreferences | null
): Promise<DeliveryOutcome> {
  const outcome: DeliveryOutcome = {
    inAppRecorded: reminder.channels.includes("in_app") && (prefs?.in_app_enabled ?? true),
    pushConfigured: ensureWebPushConfigured(),
    pushAttempted: 0,
    pushSucceeded: 0,
    pushFailed: 0,
    status: "sent",
    errors: [],
  };

  const wantsPush =
    reminder.channels.includes("push") && (prefs?.browser_push_enabled ?? true);

  if (wantsPush) {
    if (!outcome.pushConfigured) {
      outcome.errors.push("Web Push VAPID keys are not configured on the server.");
    } else {
      const { data: subs } = await adminSupabase
        .from("push_subscriptions")
        .select("*")
        .eq("user_id", reminder.user_id)
        .eq("is_active", true);

      const payload = JSON.stringify({
        title: reminder.title,
        body: reminder.message || "Just Diary Reminder",
        tag: `just-diary-${reminder.id}`,
        url: reminder.related_event_id
          ? "/calendar"
          : reminder.related_task_id
          ? "/tasks"
          : "/",
        reminderId: reminder.id,
      });

      for (const sub of (subs ?? []) as PushSubscriptionRecord[]) {
        outcome.pushAttempted++;
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            payload
          );
          outcome.pushSucceeded++;
          await adminSupabase
            .from("push_subscriptions")
            .update({ last_success_at: new Date().toISOString(), last_error: null })
            .eq("id", sub.id);
        } catch (err: unknown) {
          outcome.pushFailed++;
          const statusCode = (err as { statusCode?: number })?.statusCode;
          const message = err instanceof Error ? err.message : "Push delivery error";
          outcome.errors.push(message);

          // 404 or 410 means browser subscription expired/unsubscribed
          await adminSupabase
            .from("push_subscriptions")
            .update({
              is_active: statusCode === 404 || statusCode === 410 ? false : true,
              last_error: message,
            })
            .eq("id", sub.id);
        }
      }

      if (outcome.pushAttempted === 0) {
        outcome.errors.push("No active browser push subscriptions registered for this user.");
      }
    }
  }

  if (!outcome.inAppRecorded && outcome.pushSucceeded === 0) {
    outcome.status = "failed";
  } else if (wantsPush && outcome.pushSucceeded === 0 && outcome.inAppRecorded) {
    outcome.status = outcome.pushAttempted > 0 || !outcome.pushConfigured ? "partial" : "sent";
  } else if (outcome.pushFailed > 0 && outcome.pushSucceeded > 0) {
    outcome.status = "partial";
  }

  await adminSupabase
    .from("reminders")
    .update({
      status: outcome.status,
      sent_at: new Date().toISOString(),
      delivery_log: outcome,
    })
    .eq("id", reminder.id);

  return outcome;
}

/**
 * Generates Morning Schedule Summaries and Evening Pending-Task Summaries
 * for users whose configured local time in Asia/Kolkata (or user timezone) has arrived.
 */
export async function generateAndQueueDailySummaries(
  adminSupabase: SupabaseClient
): Promise<{ morningQueued: number; eveningQueued: number }> {
  let morningQueued = 0;
  let eveningQueued = 0;

  const { data: prefsList } = await adminSupabase
    .from("notification_preferences")
    .select("*, profiles!inner(timezone, primary_language)")
    .or("morning_summary_enabled.eq.true,evening_summary_enabled.eq.true");

  for (const row of prefsList ?? []) {
    const profileData = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
    const tz = profileData?.timezone || DEFAULT_TIMEZONE;
    const lang = profileData?.primary_language || "ml";
    const now = DateTime.now().setZone(tz);
    const todayIso = now.toISODate()!;
    const currentHHmm = now.toFormat("HH:mm");

    // Morning Summary
    if (
      row.morning_summary_enabled &&
      row.last_morning_summary_date !== todayIso &&
      currentHHmm >= String(row.morning_summary_time).slice(0, 5)
    ) {
      const startOfDay = now.startOf("day").toISO()!;
      const endOfDay = now.endOf("day").toISO()!;

      const [{ data: events }, { data: tasks }] = await Promise.all([
        adminSupabase
          .from("calendar_events")
          .select("title, start_at, is_all_day")
          .eq("user_id", row.user_id)
          .neq("status", "cancelled")
          .gte("start_at", startOfDay)
          .lte("start_at", endOfDay)
          .order("start_at", { ascending: true }),
        adminSupabase
          .from("tasks")
          .select("title, due_time")
          .eq("user_id", row.user_id)
          .eq("due_date", todayIso)
          .in("status", ["pending", "in_progress"]),
      ]);

      const eventCount = events?.length ?? 0;
      const taskCount = tasks?.length ?? 0;

      const title =
        lang === "ml"
          ? `ഇന്നത്തെ ഷെഡ്യൂൾ (${formatDDMMYYYY(todayIso, tz)})`
          : `Today's Schedule (${formatDDMMYYYY(todayIso, tz)})`;
      const message =
        lang === "ml"
          ? `ഇന്ന് ${eventCount} മീറ്റിംഗുകൾ/ഇവന്റുകളും ${taskCount} ടാസ്കുകളും ഉണ്ട്.${
              events?.[0]
                ? ` ആദ്യത്തെ ഇവന്റ്: ${events[0].title} (${
                    events[0].is_all_day ? "All day" : formatTime12h(events[0].start_at, tz)
                  }).`
                : ""
            }`
          : `You have ${eventCount} events and ${taskCount} tasks scheduled today.`;

      await adminSupabase.from("reminders").insert({
        user_id: row.user_id,
        title,
        message,
        reminder_type: "morning_summary",
        scheduled_for: now.toISO()!,
        timezone: tz,
        channels: ["in_app", ...(row.browser_push_enabled ? ["push"] : [])],
        status: "pending",
      });

      await adminSupabase
        .from("notification_preferences")
        .update({ last_morning_summary_date: todayIso })
        .eq("user_id", row.user_id);

      morningQueued++;
    }

    // Evening Pending-Task Summary
    if (
      row.evening_summary_enabled &&
      row.last_evening_summary_date !== todayIso &&
      currentHHmm >= String(row.evening_summary_time).slice(0, 5)
    ) {
      const { data: pendingTasks } = await adminSupabase
        .from("tasks")
        .select("title")
        .eq("user_id", row.user_id)
        .lte("due_date", todayIso)
        .in("status", ["pending", "in_progress", "overdue"]);

      const pendingCount = pendingTasks?.length ?? 0;
      if (pendingCount > 0) {
        const title =
          lang === "ml"
            ? `വൈകുന്നേരത്തെ ടാസ്ക് റിവ്യൂ (${formatDDMMYYYY(todayIso, tz)})`
            : `Evening Pending Tasks (${formatDDMMYYYY(todayIso, tz)})`;
        const message =
          lang === "ml"
            ? `ഇന്ന് പൂർത്തിയാക്കാനുള്ള ${pendingCount} ടാസ്കുകൾ ബാക്കിയുണ്ട്: ${pendingTasks!
                .slice(0, 3)
                .map((t) => t.title)
                .join(", ")}`
            : `You still have ${pendingCount} pending task(s): ${pendingTasks!
                .slice(0, 3)
                .map((t) => t.title)
                .join(", ")}`;

        await adminSupabase.from("reminders").insert({
          user_id: row.user_id,
          title,
          message,
          reminder_type: "evening_summary",
          scheduled_for: now.toISO()!,
          timezone: tz,
          channels: ["in_app", ...(row.browser_push_enabled ? ["push"] : [])],
          status: "pending",
        });

        eveningQueued++;
      }

      await adminSupabase
        .from("notification_preferences")
        .update({ last_evening_summary_date: todayIso })
        .eq("user_id", row.user_id);
    }
  }

  return { morningQueued, eveningQueued };
}

/**
 * Generates today's reminder rows for recurring tasks (daily/weekly/monthly/custom)
 * that have a due_time or reminder preference, deduplicated by (related_task_id, occurrence_date, reminder_type).
 */
export async function queueRecurringTaskReminders(
  adminSupabase: SupabaseClient
): Promise<{ queued: number }> {
  let queued = 0;

  const { data: recurringTasks } = await adminSupabase
    .from("tasks")
    .select("*")
    .neq("recurrence", "none")
    .neq("status", "cancelled");

  for (const task of (recurringTasks ?? []) as Task[]) {
    const [{ data: profile }, { data: prefs }] = await Promise.all([
      adminSupabase
        .from("profiles")
        .select("timezone")
        .eq("id", task.user_id)
        .maybeSingle(),
      adminSupabase
        .from("notification_preferences")
        .select("browser_push_enabled")
        .eq("user_id", task.user_id)
        .maybeSingle(),
    ]);

    const tz = profile?.timezone || DEFAULT_TIMEZONE;
    const todayIso = DateTime.now().setZone(tz).toISODate()!;
    if (!isTaskDueOnDate(task, todayIso, tz)) continue;

    // Skip if user already completed this occurrence today
    const { data: completion } = await adminSupabase
      .from("task_completions")
      .select("id")
      .eq("task_id", task.id)
      .eq("occurrence_date", todayIso)
      .maybeSingle();
    if (completion) continue;

    const timeStr = task.due_time ? task.due_time.slice(0, 5) : "09:00";
    const dueDt = DateTime.fromISO(`${todayIso}T${timeStr}`, { zone: tz });
    if (!dueDt.isValid) continue;

    const minsList =
      task.reminder_minutes && task.reminder_minutes.length > 0 ? task.reminder_minutes : [0];
    const channels = ["in_app", ...(prefs?.browser_push_enabled ? ["push"] : [])];

    for (const mins of minsList) {
      const scheduled = dueDt.minus({ minutes: mins });
      if (scheduled.toMillis() > Date.now() + 6 * 3600_000) continue;

      const { error } = await adminSupabase.from("reminders").upsert(
        {
          user_id: task.user_id,
          title: `Recurring Task: ${task.title}`,
          message: `${task.title} (${task.recurrence}) scheduled for ${formatTime12h(
            timeStr,
            tz
          )}.`,
          reminder_type: "task",
          scheduled_for: scheduled.toISO()!,
          occurrence_date: todayIso,
          timezone: tz,
          channels,
          status: "pending",
          related_task_id: task.id,
        },
        { onConflict: "related_task_id,occurrence_date,reminder_type", ignoreDuplicates: true }
      );
      if (!error) queued++;
    }
  }

  return { queued };
}
void combineDateAndTimeToIso;
