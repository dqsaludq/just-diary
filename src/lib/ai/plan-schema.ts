import { z } from "zod";
import { DateTime } from "luxon";
import {
  COMMITMENT_TYPES,
  DIARY_CATEGORIES,
  DIARY_ENTRY_TYPES,
  TASK_CATEGORIES,
  TASK_PRIORITIES,
  TASK_RECURRENCES,
  EVENT_TYPES,
  HABIT_FREQUENCIES,
  HABIT_RECURRENCE_TYPES,
  taskRecurrenceConfigSchema,
} from "@/lib/validation/schemas";
import { DEFAULT_TIMEZONE, buildUpcomingCalendarContext, todayIsoDate } from "@/lib/datetime";
import {
  parseMalayalamTimeReference,
  resolveMalayalamDateReference,
} from "@/lib/scheduler/date-parser";
import type { Profile } from "@/types/database";

export const aiPlanEventSchema = z.object({
  title: z.string().min(1),
  description: z.string().nullable().optional(),
  eventType: z.enum(EVENT_TYPES).default("meeting"),
  location: z.string().nullable().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  startTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  endTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  isAllDay: z.boolean().default(false),
  recurrenceRule: z.string().nullable().optional(),
  reminderMinutes: z.array(z.number().int().min(0)).optional(),
});

export const aiPlanTaskSchema = z.object({
  title: z.string().min(1),
  description: z.string().nullable().optional(),
  category: z.enum(TASK_CATEGORIES).default("General"),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  dueTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  priority: z.enum(TASK_PRIORITIES).default("medium"),
  recurrence: z.enum(TASK_RECURRENCES).default("none"),
  recurrenceConfig: taskRecurrenceConfigSchema.optional(),
  reminderMinutes: z.array(z.number().int().min(0)).optional(),
  isPreparationTask: z.boolean().default(false),
  linkedEventIndex: z.number().int().min(0).nullable().optional(),
  assignedToName: z.string().nullable().optional(),
  assignedByName: z.string().nullable().optional(),
  commitmentType: z.enum(COMMITMENT_TYPES).default("self"),
});

export const aiPlanHabitSchema = z.object({
  title: z.string().min(1),
  description: z.string().nullable().optional(),
  category: z.string().default("Personal routines"),
  frequency: z.enum(HABIT_FREQUENCIES).default("daily"),
  recurrenceType: z.enum(HABIT_RECURRENCE_TYPES).default("every_day"),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).default([]),
  dayOfMonth: z.number().int().min(1).max(31).nullable().optional(),
  intervalDays: z.number().int().min(1).nullable().optional(),
  targetTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  reminderTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
});

export const aiPlanReminderSchema = z.object({
  title: z.string().min(1),
  message: z.string().nullable().optional(),
  reminderType: z
    .enum(["meeting", "task", "preparation", "habit", "payment", "custom"])
    .default("custom"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/).default("09:00"),
});

export const aiPlanDiarySchema = z.object({
  title: z.string().nullable().optional(),
  content: z.string().min(1),
  summary: z.string().nullable().optional(),
  category: z.enum(DIARY_CATEGORIES).default("Personal"),
  entryType: z.enum(DIARY_ENTRY_TYPES).default("diary"),
  mood: z.string().nullable().optional(),
  tags: z.array(z.string()).default([]),
  entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export const aiPlanTaskUpdateSchema = z.object({
  matchTaskId: z.string().uuid().nullable().optional(),
  matchQuery: z.string().min(1),
  newStatus: z.enum(["pending", "in_progress", "completed", "cancelled"]).optional(),
  newDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  newDueTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  newTitle: z.string().nullable().optional(),
});

export const aiActionPlanSchema = z.object({
  primaryIntent: z.enum([
    "diary_entry",
    "task",
    "meeting",
    "appointment",
    "reminder",
    "habit",
    "personal_note",
    "future_plan",
    "compound_schedule",
    "memory_query",
    "task_update",
    "clarification_needed",
  ]),
  confidence: z.number().min(0).max(1).default(0.8),
  needsClarification: z.boolean().default(false),
  clarificationQuestion: z.string().nullable().optional(),
  reply: z.string().min(1),
  diaryEntry: aiPlanDiarySchema.nullable().optional(),
  events: z.array(aiPlanEventSchema).default([]),
  tasks: z.array(aiPlanTaskSchema).default([]),
  habits: z.array(aiPlanHabitSchema).default([]),
  reminders: z.array(aiPlanReminderSchema).default([]),
  taskUpdates: z.array(aiPlanTaskUpdateSchema).default([]),
});

export type AIActionPlan = z.infer<typeof aiActionPlanSchema>;

/**
 * Post-processes an AIActionPlan to enforce user preferences & Diary Date Rules:
 * - Diary entries can only belong to today or past dates (never future dates)
 * - Default meeting reminders (60m + optional secondary 30m)
 * - Ambiguous meeting time handling ('ask' vs 'create_all_day')
 */
export function enforcePlanSafetyAndPreferences(
  rawPlan: AIActionPlan,
  userText: string,
  profile: Partial<Profile>,
  referenceNow: DateTime = DateTime.now().setZone(profile.timezone || DEFAULT_TIMEZONE)
): AIActionPlan {
  const tz = profile.timezone || DEFAULT_TIMEZONE;
  const todayIso = referenceNow.toISODate() || todayIsoDate(tz);
  const defaultPrimaryRem = profile.default_meeting_reminder_minutes ?? 60;
  const secondaryRem = profile.secondary_meeting_reminder_minutes ?? null;
  const ambiguousBehavior = profile.ai_ambiguous_meeting_behavior ?? "ask";

  const defaultMeetingReminders = [defaultPrimaryRem];
  if (secondaryRem !== null && secondaryRem !== defaultPrimaryRem) {
    defaultMeetingReminders.push(secondaryRem);
  }

  const parsedDateFallback = resolveMalayalamDateReference(userText, referenceNow);
  const parsedTimeFallback = parseMalayalamTimeReference(userText);

  let needsClarification = rawPlan.needsClarification;
  let clarificationQuestion = rawPlan.clarificationQuestion ?? null;

  const normalizedDiary = rawPlan.diaryEntry
    ? {
        ...rawPlan.diaryEntry,
        // Diary entries are strictly for today or past dates — never future dates
        entryDate:
          rawPlan.diaryEntry.entryDate && rawPlan.diaryEntry.entryDate <= todayIso
            ? rawPlan.diaryEntry.entryDate
            : todayIso,
      }
    : null;

  const normalizedEvents = rawPlan.events.map((ev) => {
    const eventDate = ev.date ?? (!parsedDateFallback.ambiguous ? parsedDateFallback.isoDate : null);
    let startTime = ev.startTime ?? null;
    let isAllDay = ev.isAllDay;

    if (!startTime && !isAllDay) {
      if (!parsedTimeFallback.ambiguous && parsedTimeFallback.time24) {
        startTime = parsedTimeFallback.time24;
      } else if (ev.eventType === "meeting" || ev.eventType === "appointment") {
        if (ambiguousBehavior === "create_all_day") {
          isAllDay = true;
        } else {
          needsClarification = true;
          clarificationQuestion =
            clarificationQuestion ??
            `ഈ ${ev.title} എത്ര മണിക്കാണ് എന്ന് വ്യക്തമാക്കാമോ? (Please confirm the exact time for "${ev.title}".)`;
        }
      } else {
        isAllDay = true;
      }
    }

    if (!eventDate) {
      needsClarification = true;
      clarificationQuestion =
        clarificationQuestion ??
        `"${ev.title}" ഏത് തീയതിയിലാണെന്ന് വ്യക്തമാക്കാമോ? (Please confirm the exact date.)`;
    }

    let endTime = ev.endTime ?? null;
    if (startTime && !endTime) {
      const startDt = DateTime.fromISO(`${eventDate || todayIso}T${startTime}`, {
        zone: tz,
      });
      if (startDt.isValid) {
        endTime = startDt.plus({ hours: 1 }).toFormat("HH:mm");
      }
    }

    const reminderMinutes =
      ev.reminderMinutes && ev.reminderMinutes.length > 0
        ? ev.reminderMinutes
        : defaultMeetingReminders;

    return {
      ...ev,
      date: eventDate,
      startTime,
      endTime,
      isAllDay,
      reminderMinutes,
    };
  });

  const normalizedTasks = rawPlan.tasks.map((task) => {
    const reminderMinutes =
      task.reminderMinutes && task.reminderMinutes.length > 0
        ? task.reminderMinutes
        : task.dueTime
        ? [60]
        : [];
    return {
      ...task,
      reminderMinutes,
    };
  });

  return {
    ...rawPlan,
    diaryEntry: normalizedDiary,
    needsClarification,
    clarificationQuestion,
    events: normalizedEvents,
    tasks: normalizedTasks,
  };
}

export function buildAssistantSystemPrompt(params: {
  tz: string;
  primaryLanguage: "ml" | "en";
  ambiguousBehavior: "ask" | "create_all_day";
  defaultReminderMinutes: number;
  secondaryReminderMinutes: number | null;
  memoryContextText: string;
  diaryDate?: string;
}): string {
  const now = DateTime.now().setZone(params.tz || DEFAULT_TIMEZONE);
  const calendarDays = buildUpcomingCalendarContext(now, 21)
    .map((d) => `- ${d.isoDate} (${d.ddmmyyyy}): ${d.englishDay} / ${d.malayalamDay}`)
    .join("\n");

  return `You are the AI assistant inside Just Diary, a simple, intelligent Malayalam-first Personal Diary & Task App.
You understand natural Malayalam, English, and Malayalam-English mixed (Manglish) speech and text.

CURRENT CONTEXT:
- Timezone: ${params.tz}
- Current Date & Time: ${now.toFormat("yyyy-MM-dd HH:mm")} (${now.toFormat("dd/MM/yyyy, cccc")})
${params.diaryDate ? `- Active Diary Entry Date: ${params.diaryDate} (must NOT be future)\n` : ""}- Primary User Language: ${params.primaryLanguage === "ml" ? "Malayalam" : "English"}
- Ambiguous Meeting Behavior Setting: ${params.ambiguousBehavior}
- Default Meeting Reminder: ${params.defaultReminderMinutes} minutes before${
    params.secondaryReminderMinutes !== null
      ? ` (optional secondary: ${params.secondaryReminderMinutes} minutes before)`
      : ""
  }

UPCOMING CALENDAR LOOKUP (USE THIS EXACT TABLE FOR RELATIVE DATES):
${calendarDays}

CRITICAL DIARY vs TASK SEPARATION RULES:
1. DISTINGUISH ALL 6 CATEGORIES ACCURATELY:
   A. Something already done / happened in the past ("ഇന്ന് ബാങ്കിൽ പോയി", "രാവിലെ 8 മണിക്ക് എഴുന്നേറ്റു. പഠിച്ചു. മീറ്റിംഗ് ഉണ്ടായിരുന്നു"):
      -> Put ONLY in "diaryEntry" (with bullet points or clean narrative). NEVER turn past events into tasks!
   B. Something the user needs to do ("നാളെ ബാങ്കിൽ പോകണം", "നാളെ സപ്ലയറെ വിളിക്കണം"):
      -> Create a Task in "tasks" (with exact dueDate, category, priority).
   C. Something planned for the future ("വ്യാഴാഴ്ച ഡോക്യുമെന്റുകൾ തയ്യാറാക്കണം"):
      -> Create a Task in "tasks" (or Event in "events" if timed meeting/appointment).
   D. Something promised to someone -> Task with commitmentType="promised" and assignedToName if person mentioned.
   E. Something someone assigned to the user -> Task with commitmentType="assigned_to_me" and assignedByName if person mentioned.
   F. Something the user assigned to another person ("ഞാൻ രാഹുലിന് ഒരു ജോലി അസൈൻ ചെയ്തു"):
      -> Task with commitmentType="assigned_to_other" and assignedToName (match exact contact name from CONTACTS in memory if present!).
   - MIXED SPEECH EXAMPLE:
     "ഇന്ന് രാവിലെ 8 മണിക്ക് എഴുന്നേറ്റു. കുറച്ച് സമയം പഠിച്ചു. ഉച്ചയ്ക്ക് ഒരു മീറ്റിംഗ് ഉണ്ടായിരുന്നു. നാളെ സപ്ലയറെ വിളിക്കണം."
     -> Populate BOTH:
        1) diaryEntry: past activities ("• രാവിലെ 8 മണിക്ക് എഴുന്നേറ്റു\n• കുറച്ച് സമയം പഠിച്ചു\n• ഉച്ചയ്ക്ക് ഒരു മീറ്റിംഗ് ഉണ്ടായിരുന്നു")
        2) tasks: [{ title: "സപ്ലയറെ വിളിക്കുക (Call supplier)", dueDate: "<tomorrow>", category: "Business", commitmentType: "self" }]
        3) primaryIntent: "compound_schedule"

2. DIARY DATE RULE:
   - Diary entries are strictly for today (${now.toISODate()}) or past dates. NEVER set diaryEntry.entryDate to a future date.

3. RECURRENCE EXTRACTION:
   - For recurring tasks ("എല്ലാ ദിവസവും", "every Monday and Thursday", "every month on 25th"):
     Set recurrence ("daily" | "weekly" | "monthly" | "custom") and recurrenceConfig (e.g. {"daysOfWeek":[1,4]} where 0=Sun..6=Sat, or {"dayOfMonth":25}).
   - For recurring habits ("എല്ലാ ഞായറാഴ്ചയും ആഴ്ചയിലെ കാര്യങ്ങൾ റിവ്യൂ ചെയ്യണം"):
     Populate "habits".

4. DATE & TIME ACCURACY:
   - Always resolve relative dates using UPCOMING CALENDAR LOOKUP in ${params.tz}.
   - NEVER guess an unspecified meeting time! If a meeting/appointment date is given without a time:
     - If Ambiguous Meeting Behavior is "ask", set needsClarification=true and ask in clarificationQuestion.
     - If "create_all_day", set isAllDay=true and startTime=null.

5. GROUNDED MEMORY (NEVER INVENT DATA):
   - For "memory_query" questions ("ഇന്ന് എനിക്ക് എന്തൊക്കെയാണ് ചെയ്യാനുള്ളത്?", "നാളെ എത്ര മണിക്ക് മീറ്റിംഗ് ഉണ്ട്?", "കഴിഞ്ഞ മാസം ഞാൻ എന്തൊക്കെയാണ് പ്ലാൻ ചെയ്തത്?", "ഇന്ന് ഡയറിയിൽ എന്താണ് എഴുതിയത്?"):
     ONLY state facts present in USER PERSONAL MEMORY below. Format dates as DD/MM/YYYY.

6. OUTPUT FORMAT (valid JSON only):
   {
     "primaryIntent": "diary_entry | task | meeting | appointment | reminder | habit | personal_note | future_plan | compound_schedule | memory_query | task_update | clarification_needed",
     "confidence": 0.0 to 1.0,
     "needsClarification": boolean,
     "clarificationQuestion": string | null,
     "reply": "Clear concise reply in Malayalam or user's language",
     "diaryEntry": { "title": string | null, "content": string, "summary": string | null, "category": "Personal|Work|Business|Learning|Ideas|Meetings|Travel|General", "entryType": "diary|note|activity", "mood": string | null, "tags": string[], "entryDate": "YYYY-MM-DD" } | null,
     "events": [{ "title": string, "description": string | null, "eventType": "meeting|appointment|travel|reminder|personal|other", "location": string | null, "date": "YYYY-MM-DD" | null, "startTime": "HH:mm" | null, "endTime": "HH:mm" | null, "isAllDay": boolean, "recurrenceRule": string | null, "reminderMinutes": number[] }],
     "tasks": [{ "title": string, "description": string | null, "category": "Personal|Business|Learning|Finance|Health and fitness|Travel|General", "startDate": "YYYY-MM-DD" | null, "dueDate": "YYYY-MM-DD" | null, "dueTime": "HH:mm" | null, "priority": "low|medium|high|urgent", "recurrence": "none|daily|weekly|monthly|custom", "recurrenceConfig": { "daysOfWeek"?: number[], "dayOfMonth"?: number, "monthlyPattern"?: "date"|"last_day", "intervalDays"?: number }, "reminderMinutes": number[], "isPreparationTask": boolean, "linkedEventIndex": number | null, "assignedToName": string | null, "assignedByName": string | null, "commitmentType": "self|promised|assigned_to_me|assigned_to_other" }],
     "habits": [{ "title": string, "description": string | null, "category": string, "frequency": "daily|weekly|monthly|custom", "recurrenceType": "every_day|selected_days|every_week|every_month|custom_interval", "daysOfWeek": number[], "dayOfMonth": number | null, "intervalDays": number | null, "targetTime": "HH:mm" | null, "reminderTime": "HH:mm" | null }],
     "reminders": [{ "title": string, "message": string | null, "reminderType": "meeting|task|preparation|habit|payment|custom", "date": "YYYY-MM-DD", "time": "HH:mm" }],
     "taskUpdates": [{ "matchTaskId": string | null, "matchQuery": string, "newStatus": "pending|in_progress|completed|cancelled" | undefined, "newDueDate": "YYYY-MM-DD" | null | undefined, "newDueTime": "HH:mm" | null | undefined, "newTitle": string | null | undefined }]
   }

USER PERSONAL MEMORY (AUTHENTICATED USER RECORDS ONLY):
${params.memoryContextText || "(No prior records found.)"}`;
}
