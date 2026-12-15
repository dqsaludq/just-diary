-- Sahayi AI Personal Life Assistant - Complete Supabase PostgreSQL Schema
-- Includes 12 core tables + push_subscriptions, indexes, triggers, RLS, and Storage policies.

create extension if not exists "pgcrypto";

-- Shared updated_at trigger function
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 1. PROFILES (1:1 with auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  avatar_url text,
  primary_language text not null default 'ml' check (primary_language in ('ml', 'en')),
  secondary_language text not null default 'en' check (secondary_language in ('ml', 'en')),
  timezone text not null default 'Asia/Kolkata',
  date_format text not null default 'DD/MM/YYYY',
  theme text not null default 'system' check (theme in ('light', 'dark', 'system')),
  ai_auto_save_high_confidence boolean not null default true,
  ai_ambiguous_meeting_behavior text not null default 'ask' check (ai_ambiguous_meeting_behavior in ('ask', 'create_all_day')),
  ai_auto_sync_calendar boolean not null default true,
  default_meeting_reminder_minutes integer not null default 60 check (default_meeting_reminder_minutes >= 0 and default_meeting_reminder_minutes <= 10080),
  secondary_meeting_reminder_minutes integer check (secondary_meeting_reminder_minutes is null or (secondary_meeting_reminder_minutes >= 0 and secondary_meeting_reminder_minutes <= 10080)),
  save_original_audio boolean not null default true,
  speech_language text not null default 'ml-IN',
  auto_summarize_long_diary boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- 2. VOICE RECORDINGS
create table if not exists public.voice_recordings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  storage_path text,
  mime_type text not null default 'audio/webm',
  file_size_bytes bigint,
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  transcription text,
  transcription_language text default 'ml-IN',
  transcription_provider text check (transcription_provider is null or transcription_provider in ('gemini', 'openai', 'browser', 'manual')),
  status text not null default 'recorded' check (status in ('recording', 'recorded', 'transcribed', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_voice_recordings_user_created
  on public.voice_recordings(user_id, created_at desc);

create trigger trg_voice_recordings_updated_at
  before update on public.voice_recordings
  for each row execute function public.set_updated_at();

-- 3. DIARY ENTRIES
create table if not exists public.diary_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  voice_recording_id uuid references public.voice_recordings(id) on delete set null,
  title text,
  content text not null,
  original_transcript text,
  summary text,
  category text not null default 'General' check (category in ('Personal', 'Work', 'Business', 'Learning', 'Ideas', 'Meetings', 'Travel', 'General')),
  mood text,
  tags text[] not null default '{}',
  entry_date date not null,
  recorded_at timestamptz not null default now(),
  language text not null default 'ml',
  ai_metadata jsonb not null default '{}'::jsonb,
  search_vector tsvector generated always as (
    to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(content, '') || ' ' || coalesce(summary, ''))
  ) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_diary_entries_user_date
  on public.diary_entries(user_id, entry_date desc, recorded_at desc);
create index if not exists idx_diary_entries_user_category
  on public.diary_entries(user_id, category);
create index if not exists idx_diary_entries_search
  on public.diary_entries using gin(search_vector);

create trigger trg_diary_entries_updated_at
  before update on public.diary_entries
  for each row execute function public.set_updated_at();

-- 4. CALENDAR EVENTS
create table if not exists public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  description text,
  event_type text not null default 'meeting' check (event_type in ('meeting', 'appointment', 'travel', 'reminder', 'personal', 'other')),
  location text,
  start_at timestamptz not null,
  end_at timestamptz not null,
  is_all_day boolean not null default false,
  timezone text not null default 'Asia/Kolkata',
  status text not null default 'confirmed' check (status in ('confirmed', 'tentative', 'cancelled')),
  recurrence_rule text,
  reminder_minutes integer[] not null default '{60}',
  source text not null default 'app' check (source in ('app', 'google', 'ai')),
  google_event_id text,
  google_calendar_id text,
  google_etag text,
  google_updated_at timestamptz,
  sync_status text not null default 'local_only' check (sync_status in ('local_only', 'synced', 'pending_push', 'sync_error', 'deleted')),
  sync_hash text,
  last_synced_at timestamptz,
  last_modified_source text not null default 'app' check (last_modified_source in ('app', 'google')),
  source_diary_id uuid references public.diary_entries(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_calendar_events_time_order check (end_at >= start_at)
);

create index if not exists idx_calendar_events_user_range
  on public.calendar_events(user_id, start_at, end_at);
create unique index if not exists idx_calendar_events_google_unique
  on public.calendar_events(user_id, (coalesce(google_calendar_id, 'primary')), google_event_id)
  where google_event_id is not null;

create trigger trg_calendar_events_updated_at
  before update on public.calendar_events
  for each row execute function public.set_updated_at();

-- 5. TASKS
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  description text,
  category text not null default 'General' check (category in ('Personal', 'Business', 'Learning', 'Finance', 'Health and fitness', 'Travel', 'General')),
  start_date date,
  due_date date,
  due_time time,
  due_at timestamptz,
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high', 'urgent')),
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'completed', 'overdue', 'cancelled')),
  recurrence text not null default 'none' check (recurrence in ('none', 'daily', 'weekly', 'monthly', 'custom')),
  recurrence_config jsonb not null default '{}'::jsonb,
  reminder_minutes integer[] not null default '{}',
  related_event_id uuid references public.calendar_events(id) on delete set null,
  is_preparation_task boolean not null default false,
  source text not null default 'manual' check (source in ('manual', 'ai_voice', 'ai_text')),
  source_diary_id uuid references public.diary_entries(id) on delete set null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_tasks_user_due
  on public.tasks(user_id, due_date, status);
create index if not exists idx_tasks_user_status
  on public.tasks(user_id, status);
create index if not exists idx_tasks_related_event
  on public.tasks(related_event_id) where related_event_id is not null;

create trigger trg_tasks_updated_at
  before update on public.tasks
  for each row execute function public.set_updated_at();

-- 6. HABITS
create table if not exists public.habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  description text,
  category text not null default 'Personal routines',
  frequency text not null default 'daily' check (frequency in ('daily', 'weekly', 'monthly', 'custom')),
  recurrence_type text not null default 'every_day' check (recurrence_type in ('every_day', 'selected_days', 'every_week', 'every_month', 'custom_interval')),
  days_of_week integer[] not null default '{}',
  day_of_month integer check (day_of_month is null or (day_of_month >= 1 and day_of_month <= 31)),
  interval_days integer check (interval_days is null or interval_days >= 1),
  target_time time,
  reminder_enabled boolean not null default false,
  reminder_time time,
  is_active boolean not null default true,
  start_date date not null default current_date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_habits_user_active
  on public.habits(user_id, is_active, frequency);

create trigger trg_habits_updated_at
  before update on public.habits
  for each row execute function public.set_updated_at();

-- 7. HABIT COMPLETIONS
create table if not exists public.habit_completions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  habit_id uuid not null references public.habits(id) on delete cascade,
  completed_date date not null,
  completed_at timestamptz not null default now(),
  notes text,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_habit_completions_unique
  on public.habit_completions(habit_id, completed_date);
create index if not exists idx_habit_completions_user_date
  on public.habit_completions(user_id, completed_date desc);

-- 8. REMINDERS
create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  message text,
  reminder_type text not null default 'custom' check (reminder_type in ('meeting', 'task', 'preparation', 'habit', 'payment', 'custom', 'morning_summary', 'evening_summary')),
  scheduled_for timestamptz not null,
  timezone text not null default 'Asia/Kolkata',
  channels text[] not null default '{in_app,push}',
  status text not null default 'pending' check (status in ('pending', 'sent', 'partial', 'failed', 'dismissed', 'snoozed')),
  is_read boolean not null default false,
  related_task_id uuid references public.tasks(id) on delete cascade,
  related_event_id uuid references public.calendar_events(id) on delete cascade,
  related_habit_id uuid references public.habits(id) on delete cascade,
  delivery_log jsonb not null default '{}'::jsonb,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_reminders_due_pending
  on public.reminders(status, scheduled_for) where status = 'pending';
create index if not exists idx_reminders_user_scheduled
  on public.reminders(user_id, scheduled_for desc);

create trigger trg_reminders_updated_at
  before update on public.reminders
  for each row execute function public.set_updated_at();

-- 9. NOTIFICATION PREFERENCES & PUSH SUBSCRIPTIONS
create table if not exists public.notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  morning_summary_enabled boolean not null default true,
  morning_summary_time time not null default '07:00',
  evening_summary_enabled boolean not null default true,
  evening_summary_time time not null default '20:00',
  upcoming_meetings_enabled boolean not null default true,
  one_hour_reminder_enabled boolean not null default true,
  thirty_min_reminder_enabled boolean not null default false,
  overdue_tasks_enabled boolean not null default true,
  habit_reminders_enabled boolean not null default true,
  browser_push_enabled boolean not null default false,
  in_app_enabled boolean not null default true,
  google_calendar_notifications_enabled boolean not null default true,
  last_morning_summary_date date,
  last_evening_summary_date date,
  updated_at timestamptz not null default now()
);

create trigger trg_notification_preferences_updated_at
  before update on public.notification_preferences
  for each row execute function public.set_updated_at();

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  user_agent text,
  device_label text,
  is_active boolean not null default true,
  last_success_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_push_subscriptions_user_endpoint
  on public.push_subscriptions(user_id, endpoint);

create trigger trg_push_subscriptions_updated_at
  before update on public.push_subscriptions
  for each row execute function public.set_updated_at();

-- 10. GOOGLE INTEGRATIONS
create table if not exists public.google_integrations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  google_email text,
  google_account_sub text,
  calendar_id text not null default 'primary',
  access_token_encrypted text not null,
  refresh_token_encrypted text,
  token_expires_at timestamptz,
  scopes text[] not null default '{}',
  sync_token text,
  watch_channel_id text,
  watch_resource_id text,
  watch_expiration timestamptz,
  auto_sync_enabled boolean not null default true,
  last_synced_at timestamptz,
  last_sync_status text not null default 'connected',
  last_sync_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_google_integrations_updated_at
  before update on public.google_integrations
  for each row execute function public.set_updated_at();

-- 11. AI CONVERSATION HISTORY
create table if not exists public.ai_conversation_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null,
  input_mode text not null default 'text' check (input_mode in ('text', 'voice')),
  detected_intent text,
  structured_output jsonb,
  created_records jsonb not null default '[]'::jsonb,
  voice_recording_id uuid references public.voice_recordings(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_history_user_session
  on public.ai_conversation_history(user_id, session_id, created_at asc);

-- 12. ACTIVITY LOGS
create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  summary text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_activity_logs_user_created
  on public.activity_logs(user_id, created_at desc);

-- AUTO-PROVISION PROFILE & NOTIFICATION PREFERENCES ON USER SIGNUP
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(coalesce(new.email, ''), '@', 1))
  )
  on conflict (id) do nothing;

  insert into public.notification_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

create or replace trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

revoke all on function public.handle_new_user() from public, anon, authenticated;

-- ROW LEVEL SECURITY (STRICT PER-USER DATA ISOLATION)
alter table public.profiles enable row level security;
alter table public.voice_recordings enable row level security;
alter table public.diary_entries enable row level security;
alter table public.calendar_events enable row level security;
alter table public.tasks enable row level security;
alter table public.habits enable row level security;
alter table public.habit_completions enable row level security;
alter table public.reminders enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.google_integrations enable row level security;
alter table public.ai_conversation_history enable row level security;
alter table public.activity_logs enable row level security;

-- Additional FK indexes for join & cascade performance
create index if not exists idx_diary_entries_voice_recording
  on public.diary_entries(voice_recording_id) where voice_recording_id is not null;
create index if not exists idx_calendar_events_source_diary
  on public.calendar_events(source_diary_id) where source_diary_id is not null;
create index if not exists idx_tasks_source_diary
  on public.tasks(source_diary_id) where source_diary_id is not null;
create index if not exists idx_reminders_related_task
  on public.reminders(related_task_id) where related_task_id is not null;
create index if not exists idx_reminders_related_event
  on public.reminders(related_event_id) where related_event_id is not null;
create index if not exists idx_reminders_related_habit
  on public.reminders(related_habit_id) where related_habit_id is not null;
create index if not exists idx_ai_history_voice_recording
  on public.ai_conversation_history(voice_recording_id) where voice_recording_id is not null;

-- Profiles policies
create policy "Users select own profile" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
create policy "Users insert own profile" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);
create policy "Users update own profile" on public.profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- Standard user_id policies for all user-owned tables
create policy "Users manage own voice_recordings" on public.voice_recordings
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "Users manage own diary_entries" on public.diary_entries
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "Users manage own calendar_events" on public.calendar_events
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "Users manage own tasks" on public.tasks
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "Users manage own habits" on public.habits
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "Users manage own habit_completions" on public.habit_completions
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "Users manage own reminders" on public.reminders
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "Users manage own notification_preferences" on public.notification_preferences
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "Users manage own push_subscriptions" on public.push_subscriptions
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "Users manage own google_integrations" on public.google_integrations
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "Users manage own ai_conversation_history" on public.ai_conversation_history
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "Users manage own activity_logs" on public.activity_logs
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- STORAGE BUCKET FOR ORIGINAL VOICE RECORDINGS
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'voice-recordings',
  'voice-recordings',
  false,
  52428800, -- 50 MB max per recording file
  array['audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/aac', 'audio/x-m4a']
)
on conflict (id) do nothing;

create policy "Users upload own voice audio"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'voice-recordings'
    and (select auth.uid())::text = (storage.foldername(name))[1]
  );

create policy "Users read own voice audio"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'voice-recordings'
    and (select auth.uid())::text = (storage.foldername(name))[1]
  );

create policy "Users update own voice audio"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'voice-recordings'
    and (select auth.uid())::text = (storage.foldername(name))[1]
  )
  with check (
    bucket_id = 'voice-recordings'
    and (select auth.uid())::text = (storage.foldername(name))[1]
  );

create policy "Users delete own voice audio"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'voice-recordings'
    and (select auth.uid())::text = (storage.foldername(name))[1]
  );
