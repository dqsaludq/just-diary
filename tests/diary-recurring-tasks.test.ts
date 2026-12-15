import { describe, expect, it } from "vitest";
import { DateTime } from "luxon";
import { isDiaryDateAllowed, isTaskDueOnDate, getNextOccurrenceDate } from "@/lib/tasks/recurrence";
import { aiActionPlanSchema, enforcePlanSafetyAndPreferences } from "@/lib/ai/plan-schema";
import { DEFAULT_TIMEZONE } from "@/lib/datetime";
import type { Task } from "@/types/database";

describe("Diary Date Rules, Diary-to-Task Extraction & Recurring Task Occurrences", () => {
  const baseTask: Task = {
    id: "t1",
    user_id: "u1",
    title: "Test Recurring",
    description: null,
    category: "Business",
    start_date: "2026-12-01",
    due_date: null,
    due_time: "09:00",
    due_at: null,
    priority: "medium",
    status: "pending",
    recurrence: "daily",
    recurrence_config: {},
    reminder_minutes: [60],
    related_event_id: null,
    is_preparation_task: false,
    source: "manual",
    source_diary_id: null,
    assigned_to_name: null,
    assigned_to_contact_id: null,
    assigned_by_name: null,
    commitment_type: "self",
    completed_at: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  };

  it("Test 1, 2, 3: allows today & past diary dates, and strictly blocks future dates", () => {
    const today = "2026-12-14";
    expect(isDiaryDateAllowed("2026-12-14", DEFAULT_TIMEZONE, today).allowed).toBe(true);
    expect(isDiaryDateAllowed("2026-12-13", DEFAULT_TIMEZONE, today).allowed).toBe(true);
    expect(isDiaryDateAllowed("2026-11-01", DEFAULT_TIMEZONE, today).allowed).toBe(true);

    const futureRes = isDiaryDateAllowed("2026-12-15", DEFAULT_TIMEZONE, today);
    expect(futureRes.allowed).toBe(false);
    expect(futureRes.reason).toContain("Future dates are disabled");
  });

  it("Test 7: separates past diary activities from future/assigned tasks and clamps future diary dates", () => {
    const refNow = DateTime.fromISO("2026-12-14T20:00:00", { zone: DEFAULT_TIMEZONE });
    const rawPlan = aiActionPlanSchema.parse({
      primaryIntent: "compound_schedule",
      confidence: 0.94,
      needsClarification: false,
      reply: "ഇന്നത്തെ ഡയറിയും നാളത്തെ ടാസ്കും വേർതിരിച്ചു സേവ് ചെയ്തു.",
      diaryEntry: {
        title: "Daily Log",
        content: "• രാവിലെ 8 മണിക്ക് എഴുന്നേറ്റു\n• കുറച്ച് സമയം പഠിച്ചു\n• ഉച്ചയ്ക്ക് ഒരു മീറ്റിംഗ് ഉണ്ടായിരുന്നു",
        category: "Personal",
        entryType: "diary",
        entryDate: "2026-12-20", // even if model tries future date, safety guard clamps to today
      },
      tasks: [
        {
          title: "നാളെ സപ്ലയറെ വിളിക്കുക",
          category: "Business",
          dueDate: "2026-12-15",
          priority: "high",
          recurrence: "none",
          commitmentType: "self",
        },
        {
          title: "രാഹുലിന് അസൈൻ ചെയ്ത ജോലി",
          category: "Work" in {} ? "General" : "Business",
          dueDate: "2026-12-16",
          priority: "medium",
          recurrence: "none",
          assignedToName: "Rahul",
          commitmentType: "assigned_to_other",
        },
      ],
    });

    const enforced = enforcePlanSafetyAndPreferences(
      rawPlan,
      "ഇന്ന് രാവിലെ 8 മണിക്ക് എഴുന്നേറ്റു. നാളെ സപ്ലയറെ വിളിക്കണം. ഞാൻ രാഹുലിന് ഒരു ജോലി അസൈൻ ചെയ്തു.",
      { timezone: DEFAULT_TIMEZONE },
      refNow
    );

    expect(enforced.diaryEntry?.entryDate).toBe("2026-12-14");
    expect(enforced.tasks).toHaveLength(2);
    expect(enforced.tasks[1].assignedToName).toBe("Rahul");
    expect(enforced.tasks[1].commitmentType).toBe("assigned_to_other");
  });

  it("Test 8, 9, 10: evaluates Daily, Weekly (Mon+Thu), Monthly (clamped), and Custom interval tasks accurately", () => {
    // Daily
    expect(isTaskDueOnDate(baseTask, "2026-12-14", DEFAULT_TIMEZONE)).toBe(true);
    expect(isTaskDueOnDate(baseTask, "2026-11-30", DEFAULT_TIMEZONE)).toBe(false);

    // Weekly Mon (1) & Thu (4)
    const weeklyTask: Task = {
      ...baseTask,
      recurrence: "weekly",
      recurrence_config: { daysOfWeek: [1, 4] },
    };
    expect(isTaskDueOnDate(weeklyTask, "2026-12-14", DEFAULT_TIMEZONE)).toBe(true); // Mon
    expect(isTaskDueOnDate(weeklyTask, "2026-12-15", DEFAULT_TIMEZONE)).toBe(false); // Tue
    expect(isTaskDueOnDate(weeklyTask, "2026-12-17", DEFAULT_TIMEZONE)).toBe(true); // Thu

    // Monthly 31st -> clamps to Feb 28 cleanly
    const monthlyTask: Task = {
      ...baseTask,
      start_date: "2026-01-01",
      recurrence: "monthly",
      recurrence_config: { monthlyPattern: "date", dayOfMonth: 31 },
    };
    expect(isTaskDueOnDate(monthlyTask, "2026-02-28", DEFAULT_TIMEZONE)).toBe(true);
    expect(isTaskDueOnDate(monthlyTask, "2026-02-27", DEFAULT_TIMEZONE)).toBe(false);

    // Custom interval every 3 days from 2026-12-01
    const customTask: Task = {
      ...baseTask,
      recurrence: "custom",
      recurrence_config: { intervalDays: 3 },
    };
    expect(isTaskDueOnDate(customTask, "2026-12-01", DEFAULT_TIMEZONE)).toBe(true);
    expect(isTaskDueOnDate(customTask, "2026-12-04", DEFAULT_TIMEZONE)).toBe(true);
    expect(isTaskDueOnDate(customTask, "2026-12-05", DEFAULT_TIMEZONE)).toBe(false);
  });

  it("Test 12: computes next recurring occurrence after single-occurrence completion without duplicating tasks", () => {
    const weeklyTask: Task = {
      ...baseTask,
      recurrence: "weekly",
      recurrence_config: { daysOfWeek: [1, 4] }, // Mon & Thu
    };
    // Monday 2026-12-14 not yet completed -> next is 2026-12-14
    expect(getNextOccurrenceDate(weeklyTask, "2026-12-14", DEFAULT_TIMEZONE, [])).toBe(
      "2026-12-14"
    );
    // Monday 2026-12-14 completed -> next advances automatically to Thursday 2026-12-17
    expect(
      getNextOccurrenceDate(weeklyTask, "2026-12-14", DEFAULT_TIMEZONE, ["2026-12-14"])
    ).toBe("2026-12-17");
    // Daily task completed today -> next advances to tomorrow
    expect(
      getNextOccurrenceDate(baseTask, "2026-12-15", DEFAULT_TIMEZONE, ["2026-12-15"])
    ).toBe("2026-12-16");
  });
});
