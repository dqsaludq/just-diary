-- Migration 002: Contacts/People, Diary Attachments, Recurring Task Occurrence History & Diary Entry Types
-- Non-destructive upgrade preserving all existing user tables and rows.

-- 1. CONTACTS / PEOPLE (for task assignment e.g. "ഞാൻ രാഹുലിന് ഒരു ജോലി അസൈൻ ചെയ്തു")
create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  relationship text,
  phone text,
  email text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_contacts_user_name
  on public.contacts(user_id, name);

create or replace trigger trg_contacts_updated_at
  before update on public.contacts
  for each row execute function public.set_updated_at();

alter table public.contacts enable row level security;

create policy "Users manage own contacts" on public.contacts
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- 2. DIARY ENTRY TYPE & ATTACHMENTS
alter table public.diary_entries
  add column if not exists entry_type text not null default 'diary'
  check (entry_type in ('diary', 'note', 'activity'));

create table if not exists public.diary_attachments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  diary_entry_id uuid not null references public.diary_entries(id) on delete cascade,
  storage_path text not null,
  file_name text not null,
  mime_type text not null,
  file_size_bytes bigint,
  created_at timestamptz not null default now()
);

create index if not exists idx_diary_attachments_entry
  on public.diary_attachments(diary_entry_id);
create index if not exists idx_diary_attachments_user
  on public.diary_attachments(user_id, created_at desc);

alter table public.diary_attachments enable row level security;

create policy "Users manage own diary_attachments" on public.diary_attachments
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'diary-attachments',
  'diary-attachments',
  false,
  15728640, -- 15 MB per photo/attachment
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf']
)
on conflict (id) do nothing;

create policy "Users upload own diary attachments"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'diary-attachments'
    and (select auth.uid())::text = (storage.foldername(name))[1]
  );

create policy "Users read own diary attachments"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'diary-attachments'
    and (select auth.uid())::text = (storage.foldername(name))[1]
  );

create policy "Users update own diary attachments"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'diary-attachments'
    and (select auth.uid())::text = (storage.foldername(name))[1]
  )
  with check (
    bucket_id = 'diary-attachments'
    and (select auth.uid())::text = (storage.foldername(name))[1]
  );

create policy "Users delete own diary attachments"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'diary-attachments'
    and (select auth.uid())::text = (storage.foldername(name))[1]
  );

-- 3. TASK ASSIGNEE / COMMITMENT METADATA & SEPARATE RECURRING OCCURRENCE HISTORY
alter table public.tasks
  add column if not exists assigned_to_name text,
  add column if not exists assigned_to_contact_id uuid references public.contacts(id) on delete set null,
  add column if not exists assigned_by_name text,
  add column if not exists commitment_type text not null default 'self'
    check (commitment_type in ('self', 'promised', 'assigned_to_me', 'assigned_to_other'));

create index if not exists idx_tasks_assigned_contact
  on public.tasks(assigned_to_contact_id) where assigned_to_contact_id is not null;

create table if not exists public.task_completions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  occurrence_date date not null,
  completed_at timestamptz not null default now(),
  notes text,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_task_completions_unique
  on public.task_completions(task_id, occurrence_date);
create index if not exists idx_task_completions_user_date
  on public.task_completions(user_id, occurrence_date desc);

alter table public.task_completions enable row level security;

create policy "Users manage own task_completions" on public.task_completions
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- 4. RECURRING TASK REMINDER DEDUPLICATION
alter table public.reminders
  add column if not exists occurrence_date date;

create unique index if not exists idx_reminders_task_occurrence_unique
  on public.reminders(related_task_id, occurrence_date, reminder_type)
  where related_task_id is not null and occurrence_date is not null;
