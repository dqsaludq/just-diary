import type { SupabaseClient } from "@supabase/supabase-js";
import { DateTime } from "luxon";
import type { AIActionPlan } from "@/lib/ai/plan-schema";
import { DEFAULT_TIMEZONE, combineDateAndTimeToIso, todayIsoDate } from "@/lib/datetime";
import { pushLocalEventToGoogle } from "@/lib/google/calendar";
import { createEventReminders, createTaskReminders } from "@/lib/reminders/builders";
import { isDiaryDateAllowed } from "@/lib/tasks/recurrence";
import type { CalendarEvent, Profile } from "@/types/database";

export interface CommittedRecordSummary {
  type: "diary" | "event" | "task" | "habit" | "reminder" | "task_update";
  id: string;
  title: string;
  googleSynced?: boolean;
}

export async function commitAIPlanToDatabase(params: {
  supabase: SupabaseClient;
  userId: string;
  plan: AIActionPlan;
  rawText: string;
  inputMode: "text" | "voice";
  voiceRecordingId?: string | null;
  overrideDiaryDate?: string;
  profile: Partial<Profile>;
  browserPushEnabled?: boolean;
}): Promise<CommittedRecordSummary[]> {
  const {
    supabase,
    userId,
    plan,
    rawText,
    inputMode,
    voiceRecordingId,
    overrideDiaryDate,
    profile,
    browserPushEnabled,
  } = params;
  const tz = profile.timezone || DEFAULT_TIMEZONE;
  const createdRecords: CommittedRecordSummary[] = [];

  // Load user's contacts to match assigned people by name cleanly
  const { data: contacts } = await supabase
    .from("contacts")
    .select("id, name")
    .eq("user_id", userId);

  const matchContact = (name?: string | null) => {
    if (!name) return null;
    const lower = name.trim().toLowerCase();
    return (
      (contacts ?? []).find((c) => c.name.trim().toLowerCase() === lower) ??
      (contacts ?? []).find((c) => c.name.trim().toLowerCase().includes(lower)) ??
      null
    );
  };

  // 1. Diary Entry (enforcing strict Diary Date Rule: today or past only)
  let sourceDiaryId: string | null = null;
  if (plan.diaryEntry) {
    const requestedDate = overrideDiaryDate || plan.diaryEntry.entryDate || todayIsoDate(tz);
    const dateCheck = isDiaryDateAllowed(requestedDate, tz);
    const entryDate = dateCheck.allowed ? requestedDate : dateCheck.todayIso;

    const { data: diaryRow, error } = await supabase
      .from("diary_entries")
      .insert({
        user_id: userId,
        voice_recording_id: voiceRecordingId ?? null,
        title: plan.diaryEntry.title ?? null,
        content: plan.diaryEntry.content,
        original_transcript: rawText,
        summary: plan.diaryEntry.summary ?? null,
        category: plan.diaryEntry.category,
        entry_type: plan.diaryEntry.entryType || "diary",
        mood: plan.diaryEntry.mood ?? null,
        tags: plan.diaryEntry.tags ?? [],
        entry_date: entryDate,
        language: profile.primary_language || "ml",
        ai_metadata: {
          primaryIntent: plan.primaryIntent,
          confidence: plan.confidence,
        },
      })
      .select("id, title, content")
      .single();

    if (!error && diaryRow) {
      sourceDiaryId = diaryRow.id;
      createdRecords.push({
        type: "diary",
        id: diaryRow.id,
        title: diaryRow.title || diaryRow.content.slice(0, 50),
      });
    }
  }

  // 2. Calendar Events
  const insertedEventIds: string[] = [];
  for (const ev of plan.events) {
    if (!ev.date) continue;

    const startAt =
      ev.isAllDay || !ev.startTime
        ? DateTime.fromISO(ev.date, { zone: tz }).startOf("day").toISO()!
        : combineDateAndTimeToIso(ev.date, ev.startTime, tz);

    const endAt =
      ev.isAllDay || !ev.startTime
        ? DateTime.fromISO(ev.date, { zone: tz }).endOf("day").toISO()!
        : ev.endTime
        ? combineDateAndTimeToIso(ev.date, ev.endTime, tz)
        : DateTime.fromISO(startAt, { zone: tz }).plus({ hours: 1 }).toISO()!;

    const reminderMinutes =
      ev.reminderMinutes && ev.reminderMinutes.length > 0
        ? ev.reminderMinutes
        : [profile.default_meeting_reminder_minutes ?? 60];

    const { data: eventRow, error } = await supabase
      .from("calendar_events")
      .insert({
        user_id: userId,
        title: ev.title,
        description: ev.description ?? null,
        event_type: ev.eventType,
        location: ev.location ?? null,
        start_at: startAt,
        end_at: endAt,
        is_all_day: Boolean(ev.isAllDay || !ev.startTime),
        timezone: tz,
        status: "confirmed",
        recurrence_rule: ev.recurrenceRule ?? null,
        reminder_minutes: reminderMinutes,
        source: "ai",
        sync_status: profile.ai_auto_sync_calendar ? "pending_push" : "local_only",
        source_diary_id: sourceDiaryId,
      })
      .select("*")
      .single<CalendarEvent>();

    if (!error && eventRow) {
      insertedEventIds.push(eventRow.id);

      await createEventReminders(supabase, {
        userId,
        eventId: eventRow.id,
        title: eventRow.title,
        startAtIso: eventRow.start_at,
        isAllDay: eventRow.is_all_day,
        reminderMinutes,
        timezone: tz,
        browserPushEnabled,
      });

      let googleSynced = false;
      if (profile.ai_auto_sync_calendar) {
        const pushRes = await pushLocalEventToGoogle(supabase, userId, eventRow);
        googleSynced = pushRes.synced;
      }

      createdRecords.push({
        type: "event",
        id: eventRow.id,
        title: eventRow.title,
        googleSynced,
      });
    } else {
      insertedEventIds.push("");
    }
  }

  // 3. Tasks (with people/assignee matching, recurrenceConfig & source_diary_id linking)
  for (const t of plan.tasks) {
    const relatedEventId =
      t.linkedEventIndex !== null &&
      t.linkedEventIndex !== undefined &&
      insertedEventIds[t.linkedEventIndex]
        ? insertedEventIds[t.linkedEventIndex]
        : null;

    const matchedAssignee = matchContact(t.assignedToName);
    const dueAt =
      t.dueDate && t.dueTime ? combineDateAndTimeToIso(t.dueDate, t.dueTime, tz) : null;

    const { data: taskRow, error } = await supabase
      .from("tasks")
      .insert({
        user_id: userId,
        title: t.title,
        description: t.description ?? null,
        category: t.category,
        start_date: t.startDate ?? (t.recurrence !== "none" ? todayIsoDate(tz) : null),
        due_date: t.dueDate ?? null,
        due_time: t.dueTime ?? null,
        due_at: dueAt,
        priority: t.priority,
        status: "pending",
        recurrence: t.recurrence,
        recurrence_config: t.recurrenceConfig ?? {},
        reminder_minutes: t.reminderMinutes ?? [],
        related_event_id: relatedEventId,
        is_preparation_task: Boolean(t.isPreparationTask || relatedEventId),
        source: inputMode === "voice" ? "ai_voice" : "ai_text",
        source_diary_id: sourceDiaryId,
        assigned_to_name: matchedAssignee ? matchedAssignee.name : t.assignedToName ?? null,
        assigned_to_contact_id: matchedAssignee ? matchedAssignee.id : null,
        assigned_by_name: t.assignedByName ?? null,
        commitment_type: t.commitmentType || "self",
      })
      .select("id, title, due_date, due_time, category, is_preparation_task, reminder_minutes")
      .single();

    if (!error && taskRow) {
      await createTaskReminders(supabase, {
        userId,
        taskId: taskRow.id,
        title: taskRow.title,
        dueDate: taskRow.due_date,
        dueTime: taskRow.due_time,
        reminderMinutes: taskRow.reminder_minutes ?? [60],
        isPreparationTask: taskRow.is_preparation_task,
        isPayment: taskRow.category === "Finance",
        timezone: tz,
        browserPushEnabled,
      });

      createdRecords.push({
        type: "task",
        id: taskRow.id,
        title: taskRow.title,
      });
    }
  }

  // 4. Habits (never marked complete automatically!)
  for (const h of plan.habits) {
    const { data: habitRow, error } = await supabase
      .from("habits")
      .insert({
        user_id: userId,
        title: h.title,
        description: h.description ?? null,
        category: h.category,
        frequency: h.frequency,
        recurrence_type: h.recurrenceType,
        days_of_week: h.daysOfWeek ?? [],
        day_of_month: h.dayOfMonth ?? null,
        interval_days: h.intervalDays ?? null,
        target_time: h.targetTime ?? null,
        reminder_enabled: Boolean(h.reminderTime),
        reminder_time: h.reminderTime ?? null,
        is_active: true,
        start_date: todayIsoDate(tz),
      })
      .select("id, title")
      .single();

    if (!error && habitRow) {
      createdRecords.push({
        type: "habit",
        id: habitRow.id,
        title: habitRow.title,
      });
    }
  }

  // 5. Standalone Reminders
  for (const r of plan.reminders) {
    const scheduledFor = combineDateAndTimeToIso(r.date, r.time, tz);
    const { data: remRow, error } = await supabase
      .from("reminders")
      .insert({
        user_id: userId,
        title: r.title,
        message: r.message ?? null,
        reminder_type: r.reminderType,
        scheduled_for: scheduledFor,
        timezone: tz,
        channels: ["in_app", ...(browserPushEnabled ? ["push"] : [])],
        status: "pending",
      })
      .select("id, title")
      .single();

    if (!error && remRow) {
      createdRecords.push({
        type: "reminder",
        id: remRow.id,
        title: remRow.title,
      });
    }
  }

  // 6. Voice-based Task Updates
  for (const upd of plan.taskUpdates) {
    let targetId = upd.matchTaskId ?? null;
    if (!targetId) {
      const { data: candidates } = await supabase
        .from("tasks")
        .select("id, title")
        .eq("user_id", userId)
        .ilike("title", `%${upd.matchQuery}%`)
        .neq("status", "cancelled")
        .order("created_at", { ascending: false })
        .limit(1);
      targetId = candidates?.[0]?.id ?? null;
    }

    if (targetId) {
      const patch: Record<string, unknown> = {};
      if (upd.newStatus) {
        patch.status = upd.newStatus;
        patch.completed_at = upd.newStatus === "completed" ? new Date().toISOString() : null;
      }
      if (upd.newDueDate !== undefined) patch.due_date = upd.newDueDate;
      if (upd.newDueTime !== undefined) patch.due_time = upd.newDueTime;
      if (upd.newTitle) patch.title = upd.newTitle;

      const { data: updatedTask, error } = await supabase
        .from("tasks")
        .update(patch)
        .eq("id", targetId)
        .eq("user_id", userId)
        .select("id, title")
        .single();

      if (!error && updatedTask) {
        createdRecords.push({
          type: "task_update",
          id: updatedTask.id,
          title: updatedTask.title,
        });
      }
    }
  }

  if (createdRecords.length > 0) {
    await supabase.from("activity_logs").insert({
      user_id: userId,
      action: "ai_plan_committed",
      entity_type: "ai_assistant",
      summary: `AI created/updated ${createdRecords.length} record(s) from ${inputMode} input.`,
      metadata: { primaryIntent: plan.primaryIntent, createdRecords },
    });
  }

  return createdRecords;
}
