import type { SupabaseClient } from "@supabase/supabase-js";
import { DateTime } from "luxon";
import { DEFAULT_TIMEZONE, formatDDMMYYYY, formatTime12h } from "@/lib/datetime";

export interface PersonalMemorySnapshot {
  formattedContext: string;
  stats: {
    diaryCount: number;
    taskCount: number;
    eventCount: number;
    habitCount: number;
    contactCount: number;
  };
}

/**
 * Retrieves grounded personal context strictly for the authenticated user across 60 days
 * (supports "today", "yesterday", "last week", and "last month" queries).
 */
export async function fetchUserMemoryContext(
  supabase: SupabaseClient,
  userId: string,
  queryText: string,
  tz: string = DEFAULT_TIMEZONE
): Promise<PersonalMemorySnapshot> {
  const now = DateTime.now().setZone(tz);
  const sixtyDaysAgoIso = now.minus({ days: 60 }).toISODate()!;
  const sixtyDaysAheadIso = now.plus({ days: 60 }).toISODate()!;
  const yesterdayIso = now.minus({ days: 1 }).toISODate()!;

  const keywords = queryText
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3)
    .slice(0, 5);

  const [diaryRes, tasksRes, eventsRes, habitsRes, completionsRes, contactsRes] =
    await Promise.all([
      supabase
        .from("diary_entries")
        .select("id, title, content, summary, category, entry_type, entry_date, recorded_at")
        .eq("user_id", userId)
        .gte("entry_date", sixtyDaysAgoIso)
        .order("entry_date", { ascending: false })
        .limit(40),

      supabase
        .from("tasks")
        .select(
          "id, title, description, category, due_date, due_time, priority, status, recurrence, recurrence_config, is_preparation_task, assigned_to_name, assigned_by_name, commitment_type"
        )
        .eq("user_id", userId)
        .order("due_date", { ascending: true, nullsFirst: false })
        .limit(50),

      supabase
        .from("calendar_events")
        .select("id, title, description, event_type, location, start_at, end_at, is_all_day, status, source")
        .eq("user_id", userId)
        .neq("status", "cancelled")
        .gte("start_at", now.minus({ days: 60 }).toISO()!)
        .lte("start_at", sixtyDaysAheadIso)
        .order("start_at", { ascending: true })
        .limit(45),

      supabase
        .from("habits")
        .select("id, title, category, frequency, recurrence_type, days_of_week, day_of_month, is_active")
        .eq("user_id", userId)
        .eq("is_active", true)
        .limit(30),

      supabase
        .from("habit_completions")
        .select("habit_id, completed_date")
        .eq("user_id", userId)
        .gte("completed_date", now.minus({ days: 30 }).toISODate()!),

      supabase
        .from("contacts")
        .select("id, name, relationship")
        .eq("user_id", userId)
        .order("name", { ascending: true })
        .limit(50),
    ]);

  const diaryEntries = diaryRes.data ?? [];
  if (keywords.length > 0) {
    const firstKw = keywords[0];
    const { data: keywordDiary } = await supabase
      .from("diary_entries")
      .select("id, title, content, summary, category, entry_type, entry_date, recorded_at")
      .eq("user_id", userId)
      .or(`title.ilike.%${firstKw}%,content.ilike.%${firstKw}%,summary.ilike.%${firstKw}%`)
      .order("entry_date", { ascending: false })
      .limit(10);

    if (keywordDiary && keywordDiary.length > 0) {
      const seen = new Set(diaryEntries.map((d) => d.id));
      for (const item of keywordDiary) {
        if (!seen.has(item.id)) diaryEntries.push(item);
      }
    }
  }

  const tasks = tasksRes.data ?? [];
  const events = eventsRes.data ?? [];
  const habits = habitsRes.data ?? [];
  const completions = completionsRes.data ?? [];
  const contacts = contactsRes.data ?? [];

  const sections: string[] = [];

  sections.push(
    `REFERENCE DATES: Today=${formatDDMMYYYY(now.toISODate()!, tz)}, Yesterday=${formatDDMMYYYY(
      yesterdayIso,
      tz
    )}`
  );

  if (contacts.length > 0) {
    sections.push(
      "CONTACTS / PEOPLE IN APP:\n" +
        contacts
          .map((c) => `- [id:${c.id}] ${c.name}${c.relationship ? ` (${c.relationship})` : ""}`)
          .join("\n")
    );
  }

  if (tasks.length > 0) {
    sections.push(
      "TASKS:\n" +
        tasks
          .map(
            (t) =>
              `- [id:${t.id}] "${t.title}" | status:${t.status} | category:${t.category} | priority:${
                t.priority
              } | due:${t.due_date ? formatDDMMYYYY(t.due_date, tz) : "none"}${
                t.due_time ? " " + formatTime12h(t.due_time, tz) : ""
              } | recurrence:${t.recurrence}${
                t.assigned_to_name ? ` | assigned_to:${t.assigned_to_name}` : ""
              }${t.assigned_by_name ? ` | assigned_by:${t.assigned_by_name}` : ""}`
          )
          .join("\n")
    );
  }

  if (events.length > 0) {
    sections.push(
      "CALENDAR EVENTS & MEETINGS (LOCAL + GOOGLE CALENDAR):\n" +
        events
          .map(
            (e) =>
              `- [id:${e.id}] "${e.title}" (${e.event_type}, source:${e.source}) | ${
                e.is_all_day
                  ? `${formatDDMMYYYY(e.start_at, tz)} All Day`
                  : `${formatDDMMYYYY(e.start_at, tz)} ${formatTime12h(e.start_at, tz)}`
              }${e.location ? ` | loc:${e.location}` : ""}`
          )
          .join("\n")
    );
  }

  if (habits.length > 0) {
    const compMap = new Map<string, string[]>();
    for (const c of completions) {
      const arr = compMap.get(c.habit_id) ?? [];
      arr.push(formatDDMMYYYY(c.completed_date, tz));
      compMap.set(c.habit_id, arr);
    }
    sections.push(
      "HABITS & RECENT COMPLETIONS:\n" +
        habits
          .map(
            (h) =>
              `- [id:${h.id}] "${h.title}" | freq:${h.frequency} (${h.recurrence_type}) | recent_completed: ${
                (compMap.get(h.id) ?? []).slice(0, 10).join(", ") || "none"
              }`
          )
          .join("\n")
    );
  }

  if (diaryEntries.length > 0) {
    sections.push(
      "DIARY ENTRIES:\n" +
        diaryEntries
          .slice(0, 35)
          .map((d) => {
            const snippet = (d.summary || d.content).replace(/\s+/g, " ").slice(0, 320);
            return `- [${formatDDMMYYYY(d.entry_date, tz)} | ${d.entry_type} | ${d.category}] ${
              d.title ? `${d.title}: ` : ""
            }${snippet}`;
          })
          .join("\n")
    );
  }

  return {
    formattedContext: sections.join("\n\n"),
    stats: {
      diaryCount: diaryEntries.length,
      taskCount: tasks.length,
      eventCount: events.length,
      habitCount: habits.length,
      contactCount: contacts.length,
    },
  };
}
