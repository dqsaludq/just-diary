import { describe, expect, it, vi } from "vitest";
import { computeHabitStats, isHabitDueOnDate } from "@/lib/habits/recurrence";
import { createEventReminders } from "@/lib/reminders/builders";
import { dispatchReminderDelivery } from "@/lib/notifications/reminder-engine";
import { DEFAULT_TIMEZONE } from "@/lib/datetime";
import type { Habit, Reminder } from "@/types/database";

describe("Modules 5, 6, 7: Habits, Recurring Schedules & Honest Reminder Delivery", () => {
  it("Test 7 & 8: supports weekly Sunday review habits and monthly habits without auto-completing", () => {
    const weeklySundayHabit: Habit = {
      id: "h1",
      user_id: "u1",
      title: "ആഴ്ചയിലെ കാര്യങ്ങൾ റിവ്യൂ",
      description: null,
      category: "Weekly review",
      frequency: "weekly",
      recurrence_type: "selected_days",
      days_of_week: [0], // Sunday
      day_of_month: null,
      interval_days: null,
      target_time: "19:00",
      reminder_enabled: true,
      reminder_time: "18:00",
      is_active: true,
      start_date: "2026-11-01",
      created_at: "2026-11-01T00:00:00Z",
      updated_at: "2026-11-01T00:00:00Z",
    };

    // 2026-12-13 is Sunday, 2026-12-14 is Monday
    expect(isHabitDueOnDate(weeklySundayHabit, "2026-12-13", DEFAULT_TIMEZONE)).toBe(true);
    expect(isHabitDueOnDate(weeklySundayHabit, "2026-12-14", DEFAULT_TIMEZONE)).toBe(false);

    const stats = computeHabitStats(
      weeklySundayHabit,
      ["2026-12-06", "2026-12-13"],
      "2026-12-14",
      DEFAULT_TIMEZONE
    );
    expect(stats.currentStreak).toBe(2);
    expect(stats.completedToday).toBe(false);

    const monthlyHabit: Habit = {
      ...weeklySundayHabit,
      id: "h2",
      title: "Monthly financial planning",
      frequency: "monthly",
      recurrence_type: "every_month",
      days_of_week: [],
      day_of_month: 31,
      start_date: "2026-01-01",
    };

    // Feb 2026 has 28 days — clamped cleanly to 28th
    expect(isHabitDueOnDate(monthlyHabit, "2026-02-28", DEFAULT_TIMEZONE)).toBe(true);
    expect(isHabitDueOnDate(monthlyHabit, "2026-02-27", DEFAULT_TIMEZONE)).toBe(false);
  });

  it("Test 6: creates accurate 1-hour meeting reminders in Asia/Kolkata", async () => {
    const insertedRows: Array<Record<string, unknown>> = [];
    const mockSupabase = {
      from: () => ({
        insert: async (rows: Array<Record<string, unknown>>) => {
          insertedRows.push(...rows);
          return { error: null };
        },
      }),
    } as never;

    const count = await createEventReminders(mockSupabase, {
      userId: "u1",
      eventId: "e1",
      title: "Client Meeting",
      startAtIso: "2099-12-18T10:00:00+05:30",
      isAllDay: false,
      reminderMinutes: [60, 30],
      timezone: DEFAULT_TIMEZONE,
      browserPushEnabled: true,
    });

    expect(count).toBe(2);
    expect(insertedRows).toHaveLength(2);
    // 10:00 IST minus 60 minutes = 09:00 IST (+05:30)
    expect(String(insertedRows[0].scheduled_for)).toContain("2099-12-18T09:00:00");
    expect(String(insertedRows[1].scheduled_for)).toContain("2099-12-18T09:30:00");
  });

  it("Test 11: never claims push delivery succeeded when VAPID/subscriptions are absent", async () => {
    vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", "");
    vi.stubEnv("VAPID_PRIVATE_KEY", "");

    const updates: Array<Record<string, unknown>> = [];
    const mockAdmin = {
      from: () => ({
        update: (payload: Record<string, unknown>) => {
          updates.push(payload);
          return { eq: async () => ({ error: null }) };
        },
      }),
    } as never;

    const reminder: Reminder = {
      id: "r1",
      user_id: "u1",
      title: "Test",
      message: "Body",
      reminder_type: "meeting",
      scheduled_for: new Date().toISOString(),
      timezone: DEFAULT_TIMEZONE,
      channels: ["in_app", "push"],
      status: "pending",
      is_read: false,
      related_task_id: null,
      related_event_id: null,
      related_habit_id: null,
      delivery_log: {},
      sent_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const outcome = await dispatchReminderDelivery(mockAdmin, reminder, null);
    expect(outcome.pushConfigured).toBe(false);
    expect(outcome.pushSucceeded).toBe(0);
    expect(outcome.status).toBe("partial");
    expect(updates[0].status).toBe("partial");

    vi.unstubAllEnvs();
  });
});
