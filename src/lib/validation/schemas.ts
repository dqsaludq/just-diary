import { z } from "zod";

export const DIARY_CATEGORIES = [
  "Personal",
  "Work",
  "Business",
  "Learning",
  "Ideas",
  "Meetings",
  "Travel",
  "General",
] as const;

export const DIARY_ENTRY_TYPES = ["diary", "note", "activity"] as const;

export const TASK_CATEGORIES = [
  "Personal",
  "Business",
  "Learning",
  "Finance",
  "Health and fitness",
  "Travel",
  "General",
] as const;

export const TASK_PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export const TASK_STATUSES = [
  "pending",
  "in_progress",
  "completed",
  "overdue",
  "cancelled",
] as const;
export const TASK_RECURRENCES = ["none", "daily", "weekly", "monthly", "custom"] as const;
export const COMMITMENT_TYPES = [
  "self",
  "promised",
  "assigned_to_me",
  "assigned_to_other",
] as const;

export const EVENT_TYPES = [
  "meeting",
  "appointment",
  "travel",
  "reminder",
  "personal",
  "other",
] as const;

export const HABIT_FREQUENCIES = ["daily", "weekly", "monthly", "custom"] as const;
export const HABIT_RECURRENCE_TYPES = [
  "every_day",
  "selected_days",
  "every_week",
  "every_month",
  "custom_interval",
] as const;

export const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD date");
export const timeHHmmSchema = z
  .string()
  .regex(/^\d{2}:\d{2}(:\d{2})?$/, "Expected HH:mm time");

export const profileUpdateSchema = z.object({
  full_name: z.string().max(120).nullable().optional(),
  primary_language: z.enum(["ml", "en"]).optional(),
  secondary_language: z.enum(["ml", "en"]).optional(),
  timezone: z.string().min(1).max(64).optional(),
  date_format: z.enum(["DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"]).optional(),
  theme: z.enum(["light", "dark", "system"]).optional(),
  ai_auto_save_high_confidence: z.boolean().optional(),
  ai_ambiguous_meeting_behavior: z.enum(["ask", "create_all_day"]).optional(),
  ai_auto_sync_calendar: z.boolean().optional(),
  default_meeting_reminder_minutes: z.number().int().min(0).max(10080).optional(),
  secondary_meeting_reminder_minutes: z.number().int().min(0).max(10080).nullable().optional(),
  save_original_audio: z.boolean().optional(),
  speech_language: z.string().min(2).max(16).optional(),
  auto_summarize_long_diary: z.boolean().optional(),
});

export const contactCreateSchema = z.object({
  name: z.string().min(1, "Name is required").max(120),
  relationship: z.string().max(80).nullable().optional(),
  phone: z.string().max(40).nullable().optional(),
  email: z.string().email().nullable().optional().or(z.literal("")),
  notes: z.string().max(1000).nullable().optional(),
});

export const contactUpdateSchema = contactCreateSchema.partial();

export const diaryCreateSchema = z.object({
  title: z.string().max(200).nullable().optional(),
  content: z.string().min(1, "Diary content cannot be empty").max(50000),
  original_transcript: z.string().max(50000).nullable().optional(),
  summary: z.string().max(5000).nullable().optional(),
  category: z.enum(DIARY_CATEGORIES).default("General"),
  entry_type: z.enum(DIARY_ENTRY_TYPES).default("diary"),
  mood: z.string().max(40).nullable().optional(),
  tags: z.array(z.string().max(40)).max(20).optional(),
  entry_date: isoDateSchema.optional(),
  recorded_at: z.string().datetime().optional(),
  language: z.string().max(16).default("ml"),
  voice_recording_id: z.string().uuid().nullable().optional(),
});

export const diaryUpdateSchema = diaryCreateSchema.partial();

export const taskRecurrenceConfigSchema = z
  .object({
    daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7).optional(),
    dayOfMonth: z.number().int().min(1).max(31).optional(),
    monthlyPattern: z.enum(["date", "last_day"]).optional(),
    intervalDays: z.number().int().min(1).max(365).optional(),
  })
  .passthrough();

export const taskCreateSchema = z.object({
  title: z.string().min(1, "Task title is required").max(250),
  description: z.string().max(5000).nullable().optional(),
  category: z.enum(TASK_CATEGORIES).default("General"),
  start_date: isoDateSchema.nullable().optional(),
  due_date: isoDateSchema.nullable().optional(),
  due_time: timeHHmmSchema.nullable().optional(),
  priority: z.enum(TASK_PRIORITIES).default("medium"),
  status: z.enum(TASK_STATUSES).default("pending"),
  recurrence: z.enum(TASK_RECURRENCES).default("none"),
  recurrence_config: taskRecurrenceConfigSchema.optional(),
  reminder_minutes: z.array(z.number().int().min(0).max(10080)).max(5).optional(),
  related_event_id: z.string().uuid().nullable().optional(),
  is_preparation_task: z.boolean().optional(),
  source: z.enum(["manual", "ai_voice", "ai_text"]).optional(),
  source_diary_id: z.string().uuid().nullable().optional(),
  assigned_to_name: z.string().max(120).nullable().optional(),
  assigned_to_contact_id: z.string().uuid().nullable().optional(),
  assigned_by_name: z.string().max(120).nullable().optional(),
  commitment_type: z.enum(COMMITMENT_TYPES).default("self"),
});

export const taskUpdateSchema = taskCreateSchema.partial();

export const taskOccurrenceToggleSchema = z.object({
  occurrence_date: isoDateSchema,
  completed: z.boolean(),
  notes: z.string().max(500).nullable().optional(),
});

export const calendarEventCreateSchema = z.object({
  title: z.string().min(1, "Event title is required").max(250),
  description: z.string().max(5000).nullable().optional(),
  event_type: z.enum(EVENT_TYPES).default("meeting"),
  location: z.string().max(300).nullable().optional(),
  start_at: z.string().min(1),
  end_at: z.string().min(1),
  is_all_day: z.boolean().default(false),
  timezone: z.string().default("Asia/Kolkata"),
  status: z.enum(["confirmed", "tentative", "cancelled"]).default("confirmed"),
  recurrence_rule: z.string().max(300).nullable().optional(),
  reminder_minutes: z.array(z.number().int().min(0).max(10080)).max(5).optional(),
  sync_to_google: z.boolean().optional(),
});

export const calendarEventUpdateSchema = calendarEventCreateSchema.partial();

export const habitCreateSchema = z.object({
  title: z.string().min(1, "Habit title is required").max(200),
  description: z.string().max(2000).nullable().optional(),
  category: z.string().min(1).max(80).default("Personal routines"),
  frequency: z.enum(HABIT_FREQUENCIES).default("daily"),
  recurrence_type: z.enum(HABIT_RECURRENCE_TYPES).default("every_day"),
  days_of_week: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  day_of_month: z.number().int().min(1).max(31).nullable().optional(),
  interval_days: z.number().int().min(1).max(365).nullable().optional(),
  target_time: timeHHmmSchema.nullable().optional(),
  reminder_enabled: z.boolean().default(false),
  reminder_time: timeHHmmSchema.nullable().optional(),
  is_active: z.boolean().default(true),
  start_date: isoDateSchema.optional(),
});

export const habitUpdateSchema = habitCreateSchema.partial();

export const habitToggleSchema = z.object({
  completed_date: isoDateSchema,
  completed: z.boolean(),
  notes: z.string().max(500).nullable().optional(),
});

export const reminderCreateSchema = z.object({
  title: z.string().min(1).max(250),
  message: z.string().max(1000).nullable().optional(),
  reminder_type: z
    .enum([
      "meeting",
      "task",
      "preparation",
      "habit",
      "payment",
      "custom",
      "morning_summary",
      "evening_summary",
    ])
    .default("custom"),
  scheduled_for: z.string().min(1),
  timezone: z.string().default("Asia/Kolkata"),
  channels: z.array(z.enum(["in_app", "push", "google_calendar"])).min(1).default(["in_app", "push"]),
  related_task_id: z.string().uuid().nullable().optional(),
  related_event_id: z.string().uuid().nullable().optional(),
  related_habit_id: z.string().uuid().nullable().optional(),
});

export const notificationPrefsUpdateSchema = z.object({
  morning_summary_enabled: z.boolean().optional(),
  morning_summary_time: timeHHmmSchema.optional(),
  evening_summary_enabled: z.boolean().optional(),
  evening_summary_time: timeHHmmSchema.optional(),
  upcoming_meetings_enabled: z.boolean().optional(),
  one_hour_reminder_enabled: z.boolean().optional(),
  thirty_min_reminder_enabled: z.boolean().optional(),
  overdue_tasks_enabled: z.boolean().optional(),
  habit_reminders_enabled: z.boolean().optional(),
  browser_push_enabled: z.boolean().optional(),
  in_app_enabled: z.boolean().optional(),
  google_calendar_notifications_enabled: z.boolean().optional(),
});

export const pushSubscriptionSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
  device_label: z.string().max(120).optional(),
});

export const aiProcessRequestSchema = z.object({
  text: z.string().min(1, "Input text is required").max(15000),
  input_mode: z.enum(["text", "voice"]).default("text"),
  session_id: z.string().uuid().optional(),
  voice_recording_id: z.string().uuid().nullable().optional(),
  entry_date: isoDateSchema.optional(),
  commit: z.boolean().optional(),
});
