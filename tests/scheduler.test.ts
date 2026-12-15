import { describe, expect, it } from "vitest";
import { DateTime } from "luxon";
import {
  parseMalayalamTimeReference,
  resolveMalayalamDateReference,
} from "@/lib/scheduler/date-parser";
import {
  aiActionPlanSchema,
  enforcePlanSafetyAndPreferences,
} from "@/lib/ai/plan-schema";
import { DEFAULT_TIMEZONE, formatDDMMYYYY } from "@/lib/datetime";

describe("Module 3: Malayalam & English Date/Time Interpretation (Asia/Kolkata)", () => {
  // Reference Monday 2026-12-14 10:00 IST
  const refNow = DateTime.fromISO("2026-12-14T10:00:00", { zone: DEFAULT_TIMEZONE });

  it("Test 3a: resolves 'ഇന്ന്' (today), 'നാളെ' (tomorrow), and 'മറ്റന്നാൾ' (day after tomorrow)", () => {
    expect(resolveMalayalamDateReference("ഇന്ന് തന്നെ റെഡിയാക്കണം", refNow).isoDate).toBe(
      "2026-12-14"
    );
    expect(resolveMalayalamDateReference("നാളെ സപ്ലയറെ വിളിക്കണം", refNow).isoDate).toBe(
      "2026-12-15"
    );
    expect(resolveMalayalamDateReference("മറ്റന്നാൾ മീറ്റിംഗ് ഉണ്ട്", refNow).isoDate).toBe(
      "2026-12-16"
    );
  });

  it("Test 3b: resolves Malayalam weekdays like വെള്ളിയാഴ്ച and വ്യാഴാഴ്ച accurately", () => {
    const friday = resolveMalayalamDateReference(
      "വെള്ളിയാഴ്ച രാവിലെ 10 മണിക്ക് ഒരു മീറ്റിംഗ് ഉണ്ട്",
      refNow
    );
    expect(friday.isoDate).toBe("2026-12-18");
    expect(friday.formattedDate).toBe("18/12/2026");

    const thursday = resolveMalayalamDateReference("വ്യാഴാഴ്ച തയ്യാറെടുപ്പ് നടത്തണം", refNow);
    expect(thursday.isoDate).toBe("2026-12-17");
    expect(thursday.formattedDate).toBe("17/12/2026");
  });

  it("Test 3c: resolves 'ഈ മാസം 25-ാം തീയതി' and DD/MM/YYYY formats", () => {
    const billDate = resolveMalayalamDateReference(
      "ഈ മാസം 25-ാം തീയതി ഒരു ബിൽ അടയ്ക്കണം",
      refNow
    );
    expect(billDate.isoDate).toBe("2026-12-25");
    expect(formatDDMMYYYY(billDate.isoDate!)).toBe("25/12/2026");

    const explicitDmy = resolveMalayalamDateReference("Meeting on 05/01/2027", refNow);
    expect(explicitDmy.isoDate).toBe("2027-01-05");
  });

  it("Test 3d: parses Malayalam time references and marks bare ambiguous times", () => {
    const morning8 = parseMalayalamTimeReference("നാളെ രാവിലെ 8 മണിക്ക്");
    expect(morning8.time24).toBe("08:00");
    expect(morning8.ambiguous).toBe(false);

    const evening5 = parseMalayalamTimeReference("വൈകുന്നേരം 5 മണിക്ക്");
    expect(evening5.time24).toBe("17:00");
    expect(evening5.ambiguous).toBe(false);

    const bare8 = parseMalayalamTimeReference("8 മണിക്ക്");
    expect(bare8.ambiguous).toBe(true);
  });

  it("Test 4: enforces compound meeting + preparation task & default 1h + optional 30m reminders", () => {
    const rawPlan = aiActionPlanSchema.parse({
      primaryIntent: "compound_schedule",
      confidence: 0.95,
      needsClarification: false,
      clarificationQuestion: null,
      reply: "വെള്ളിയാഴ്ച രാവിലെ 10 മണിക്ക് മീറ്റിംഗും വ്യാഴാഴ്ച തയ്യാറെടുപ്പ് ടാസ്കും ചേർത്തു.",
      diaryEntry: null,
      events: [
        {
          title: "Meeting",
          eventType: "meeting",
          date: "2026-12-18",
          startTime: "10:00",
          endTime: null,
          isAllDay: false,
        },
      ],
      tasks: [
        {
          title: "മീറ്റിംഗിനുള്ള തയ്യാറെടുപ്പ് നടത്തുക",
          category: "Business",
          dueDate: "2026-12-17",
          dueTime: "18:00",
          priority: "high",
          recurrence: "none",
          isPreparationTask: true,
          linkedEventIndex: 0,
        },
      ],
      habits: [],
      reminders: [],
      taskUpdates: [],
    });

    const enforced = enforcePlanSafetyAndPreferences(
      rawPlan,
      "എനിക്ക് വെള്ളിയാഴ്ച രാവിലെ 10 മണിക്ക് ഒരു മീറ്റിംഗ് ഉണ്ട്. അതിന് വ്യാഴാഴ്ച തയ്യാറെടുപ്പ് നടത്തണം.",
      {
        timezone: DEFAULT_TIMEZONE,
        default_meeting_reminder_minutes: 60,
        secondary_meeting_reminder_minutes: 30,
        ai_ambiguous_meeting_behavior: "ask",
      },
      refNow
    );

    expect(enforced.needsClarification).toBe(false);
    expect(enforced.events[0].endTime).toBe("11:00");
    expect(enforced.events[0].reminderMinutes).toEqual([60, 30]);
    expect(enforced.tasks[0].isPreparationTask).toBe(true);
    expect(enforced.tasks[0].linkedEventIndex).toBe(0);
  });

  it("asks for clarification instead of guessing when meeting time is missing and setting is 'ask'", () => {
    const rawPlan = aiActionPlanSchema.parse({
      primaryIntent: "meeting",
      confidence: 0.88,
      needsClarification: false,
      clarificationQuestion: null,
      reply: "Scheduled meeting on Friday.",
      events: [
        {
          title: "Friday Meeting",
          eventType: "meeting",
          date: "2026-12-18",
          startTime: null,
          endTime: null,
          isAllDay: false,
        },
      ],
    });

    const enforced = enforcePlanSafetyAndPreferences(
      rawPlan,
      "I have a meeting on Friday",
      { ai_ambiguous_meeting_behavior: "ask" },
      refNow
    );

    expect(enforced.needsClarification).toBe(true);
    expect(enforced.clarificationQuestion).toBeTruthy();
  });

  it("creates an all-day event when meeting time is missing and setting is 'create_all_day'", () => {
    const rawPlan = aiActionPlanSchema.parse({
      primaryIntent: "meeting",
      confidence: 0.88,
      needsClarification: false,
      reply: "Created all-day meeting on Friday.",
      events: [
        {
          title: "Friday Meeting",
          eventType: "meeting",
          date: "2026-12-18",
          startTime: null,
          endTime: null,
          isAllDay: false,
        },
      ],
    });

    const enforced = enforcePlanSafetyAndPreferences(
      rawPlan,
      "I have a meeting on Friday",
      { ai_ambiguous_meeting_behavior: "create_all_day" },
      refNow
    );

    expect(enforced.needsClarification).toBe(false);
    expect(enforced.events[0].isAllDay).toBe(true);
  });
});
