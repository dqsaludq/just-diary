export type LanguageCode = "ml" | "en";
export type ThemeMode = "light" | "dark" | "system";
export type AmbiguousMeetingBehavior = "ask" | "create_all_day";

export type DiaryCategory =
  | "Personal"
  | "Work"
  | "Business"
  | "Learning"
  | "Ideas"
  | "Meetings"
  | "Travel"
  | "General";

export type DiaryEntryType = "diary" | "note" | "activity";

export type TaskCategory =
  | "Personal"
  | "Business"
  | "Learning"
  | "Finance"
  | "Health and fitness"
  | "Travel"
  | "General";

export type TaskPriority = "low" | "medium" | "high" | "urgent";
export type TaskStatus = "pending" | "in_progress" | "completed" | "overdue" | "cancelled";
export type TaskRecurrence = "none" | "daily" | "weekly" | "monthly" | "custom";
export type CommitmentType = "self" | "promised" | "assigned_to_me" | "assigned_to_other";

export type EventType = "meeting" | "appointment" | "travel" | "reminder" | "personal" | "other";
export type EventStatus = "confirmed" | "tentative" | "cancelled";
export type SyncStatus = "local_only" | "synced" | "pending_push" | "sync_error" | "deleted";

export type HabitFrequency = "daily" | "weekly" | "monthly" | "custom";
export type HabitRecurrenceType =
  | "every_day"
  | "selected_days"
  | "every_week"
  | "every_month"
  | "custom_interval";

export type ReminderType =
  | "meeting"
  | "task"
  | "preparation"
  | "habit"
  | "payment"
  | "custom"
  | "morning_summary"
  | "evening_summary";

export type ReminderStatus = "pending" | "sent" | "partial" | "failed" | "dismissed" | "snoozed";

export interface Profile {
  id: string;
  email: string | null;
  full_name: string | null;
  avatar_url: string | null;
  primary_language: LanguageCode;
  secondary_language: LanguageCode;
  timezone: string;
  date_format: string;
  theme: ThemeMode;
  ai_auto_save_high_confidence: boolean;
  ai_ambiguous_meeting_behavior: AmbiguousMeetingBehavior;
  ai_auto_sync_calendar: boolean;
  default_meeting_reminder_minutes: number;
  secondary_meeting_reminder_minutes: number | null;
  save_original_audio: boolean;
  speech_language: string;
  auto_summarize_long_diary: boolean;
  created_at: string;
  updated_at: string;
}

export interface Contact {
  id: string;
  user_id: string;
  name: string;
  relationship: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface VoiceRecording {
  id: string;
  user_id: string;
  storage_path: string | null;
  mime_type: string;
  file_size_bytes: number | null;
  duration_seconds: number;
  transcription: string | null;
  transcription_language: string | null;
  transcription_provider: "gemini" | "openai" | "browser" | "manual" | null;
  status: "recording" | "recorded" | "transcribed" | "failed";
  created_at: string;
  updated_at: string;
}

export interface DiaryAttachment {
  id: string;
  user_id: string;
  diary_entry_id: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  file_size_bytes: number | null;
  created_at: string;
  signed_url?: string | null;
}

export interface DiaryEntry {
  id: string;
  user_id: string;
  voice_recording_id: string | null;
  title: string | null;
  content: string;
  original_transcript: string | null;
  summary: string | null;
  category: DiaryCategory;
  entry_type: DiaryEntryType;
  mood: string | null;
  tags: string[];
  entry_date: string;
  recorded_at: string;
  language: string;
  ai_metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  voice_recording?: VoiceRecording | null;
  attachments?: DiaryAttachment[];
  related_tasks?: Task[];
}

export interface CalendarEvent {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  event_type: EventType;
  location: string | null;
  start_at: string;
  end_at: string;
  is_all_day: boolean;
  timezone: string;
  status: EventStatus;
  recurrence_rule: string | null;
  reminder_minutes: number[];
  source: "app" | "google" | "ai";
  google_event_id: string | null;
  google_calendar_id: string | null;
  google_etag: string | null;
  google_updated_at: string | null;
  sync_status: SyncStatus;
  sync_hash: string | null;
  last_synced_at: string | null;
  last_modified_source: "app" | "google";
  source_diary_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskRecurrenceConfig {
  daysOfWeek?: number[]; // 0=Sun..6=Sat
  dayOfMonth?: number;
  monthlyPattern?: "date" | "last_day";
  intervalDays?: number;
  [key: string]: unknown;
}

export interface TaskCompletion {
  id: string;
  user_id: string;
  task_id: string;
  occurrence_date: string;
  completed_at: string;
  notes: string | null;
  created_at: string;
}

export interface Task {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  category: TaskCategory;
  start_date: string | null;
  due_date: string | null;
  due_time: string | null;
  due_at: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  recurrence: TaskRecurrence;
  recurrence_config: TaskRecurrenceConfig;
  reminder_minutes: number[];
  related_event_id: string | null;
  is_preparation_task: boolean;
  source: "manual" | "ai_voice" | "ai_text";
  source_diary_id: string | null;
  assigned_to_name: string | null;
  assigned_to_contact_id: string | null;
  assigned_by_name: string | null;
  commitment_type: CommitmentType;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  // Computed client/API helpers for recurring occurrences
  completed_on_target_date?: boolean;
  completion_history?: TaskCompletion[];
  next_occurrence_date?: string | null;
}

export interface Habit {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  category: string;
  frequency: HabitFrequency;
  recurrence_type: HabitRecurrenceType;
  days_of_week: number[];
  day_of_month: number | null;
  interval_days: number | null;
  target_time: string | null;
  reminder_enabled: boolean;
  reminder_time: string | null;
  is_active: boolean;
  start_date: string;
  created_at: string;
  updated_at: string;
}

export interface HabitCompletion {
  id: string;
  user_id: string;
  habit_id: string;
  completed_date: string;
  completed_at: string;
  notes: string | null;
  created_at: string;
}

export interface Reminder {
  id: string;
  user_id: string;
  title: string;
  message: string | null;
  reminder_type: ReminderType;
  scheduled_for: string;
  occurrence_date?: string | null;
  timezone: string;
  channels: string[];
  status: ReminderStatus;
  is_read: boolean;
  related_task_id: string | null;
  related_event_id: string | null;
  related_habit_id: string | null;
  delivery_log: Record<string, unknown>;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface NotificationPreferences {
  user_id: string;
  morning_summary_enabled: boolean;
  morning_summary_time: string;
  evening_summary_enabled: boolean;
  evening_summary_time: string;
  upcoming_meetings_enabled: boolean;
  one_hour_reminder_enabled: boolean;
  thirty_min_reminder_enabled: boolean;
  overdue_tasks_enabled: boolean;
  habit_reminders_enabled: boolean;
  browser_push_enabled: boolean;
  in_app_enabled: boolean;
  google_calendar_notifications_enabled: boolean;
  last_morning_summary_date: string | null;
  last_evening_summary_date: string | null;
  updated_at: string;
}

export interface PushSubscriptionRecord {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  user_agent: string | null;
  device_label: string | null;
  is_active: boolean;
  last_success_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface GoogleIntegrationPublic {
  connected: boolean;
  google_email: string | null;
  calendar_id: string;
  auto_sync_enabled: boolean;
  last_synced_at: string | null;
  last_sync_status: string;
  last_sync_error: string | null;
}

export interface AIConversationMessage {
  id: string;
  user_id: string;
  session_id: string;
  role: "user" | "assistant" | "system";
  content: string;
  input_mode: "text" | "voice";
  detected_intent: string | null;
  structured_output: Record<string, unknown> | null;
  created_records: Array<{ type: string; id: string; title: string }>;
  voice_recording_id: string | null;
  created_at: string;
}

export interface IntegrationStatusSummary {
  supabase: {
    configured: boolean;
    hasServiceRole: boolean;
  };
  ai: {
    configured: boolean;
    provider: "gemini" | "openai" | "none";
    geminiConfigured: boolean;
    openaiConfigured: boolean;
  };
  googleCalendar: {
    configured: boolean;
    hasEncryptionKey: boolean;
  };
  webPush: {
    configured: boolean;
    vapidPublicKeyPresent: boolean;
  };
  cron: {
    configured: boolean;
  };
}
