"use client";

import React, { useCallback, useEffect, useState } from "react";
import { DateTime } from "luxon";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
  Pencil,
  Trash2,
  MapPin,
  CheckCircle2,
  Circle,
  GripVertical,
  ArrowRightLeft,
} from "lucide-react";
import { useApp } from "@/components/providers/AppProvider";
import {
  DEFAULT_TIMEZONE,
  combineDateAndTimeToIso,
  formatDDMMYYYY,
  formatTime12h,
  getWeekdayInfo,
  todayIsoDate,
} from "@/lib/datetime";
import { EVENT_TYPES } from "@/lib/validation/schemas";
import type { CalendarEvent, EventType, Habit, Task } from "@/types/database";

interface DayBundle {
  dateInfo: {
    isoDate: string;
    formattedDate: string;
    malayalamDay: string;
    englishDay: string;
  };
  events: CalendarEvent[];
  tasks: Array<Task & { completed_on_target_date?: boolean }>;
  habits: Array<Habit & { completedOnDate: boolean }>;
  pendingCount: number;
  completedCount: number;
}

export default function CalendarPlannerPage() {
  const { profile, googleIntegration, integrations } = useApp();
  const tz = profile?.timezone || DEFAULT_TIMEZONE;

  const [view, setView] = useState<"week" | "month" | "day">("week");
  const [selectedDate, setSelectedDate] = useState(todayIsoDate(tz));
  const [daysData, setDaysData] = useState<DayBundle[]>([]);
  const [futurePlans, setFuturePlans] = useState<Task[]>([]);
  const [timeline, setTimeline] = useState<
    Array<{
      id: string;
      kind: "event" | "task" | "habit" | "reminder";
      title: string;
      subtitle?: string | null;
      timeLabel: string;
      completed: boolean;
      meta: Record<string, unknown>;
    }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [movingTaskId, setMovingTaskId] = useState<string | null>(null);
  const [moveTargetDate, setMoveTargetDate] = useState(selectedDate);

  // Event create / edit form
  const [showNewEvent, setShowNewEvent] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [evTitle, setEvTitle] = useState("");
  const [evType, setEvType] = useState<EventType>("meeting");
  const [evDate, setEvDate] = useState(selectedDate);
  const [evStartTime, setEvStartTime] = useState("10:00");
  const [evEndTime, setEvEndTime] = useState("11:00");
  const [evAllDay, setEvAllDay] = useState(false);
  const [evLocation, setEvLocation] = useState("");
  const [evDesc, setEvDesc] = useState("");
  const [evRrule, setEvRrule] = useState("");
  const [rem60, setRem60] = useState(true);
  const [rem30, setRem30] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/planner?mode=${view}&date=${selectedDate}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const json = await res.json();
        if (view === "day") {
          setTimeline(json.timeline ?? []);
        } else {
          setDaysData(json.days ?? []);
          setFuturePlans(json.futurePlans ?? []);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [selectedDate, view]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleStepDate = (delta: number) => {
    const base = DateTime.fromISO(selectedDate, { zone: tz });
    const next =
      view === "month"
        ? base.plus({ months: delta })
        : view === "week"
        ? base.plus({ weeks: delta })
        : base.plus({ days: delta });
    setSelectedDate(next.toISODate()!);
  };

  const openNewEventForm = () => {
    setEditingEventId(null);
    setEvTitle("");
    setEvType("meeting");
    setEvDate(selectedDate);
    setEvStartTime("10:00");
    setEvEndTime("11:00");
    setEvAllDay(false);
    setEvLocation("");
    setEvDesc("");
    setEvRrule("");
    setRem60(true);
    setRem30(false);
    setShowNewEvent((v) => (editingEventId ? true : !v));
  };

  const openEditEventForm = (ev: CalendarEvent) => {
    const startDt = DateTime.fromISO(ev.start_at, { zone: ev.timezone || tz });
    const endDt = DateTime.fromISO(ev.end_at, { zone: ev.timezone || tz });
    setEditingEventId(ev.id);
    setEvTitle(ev.title);
    setEvType(ev.event_type);
    setEvDate(startDt.isValid ? startDt.toISODate()! : selectedDate);
    setEvStartTime(startDt.isValid ? startDt.toFormat("HH:mm") : "10:00");
    setEvEndTime(endDt.isValid ? endDt.toFormat("HH:mm") : "11:00");
    setEvAllDay(Boolean(ev.is_all_day));
    setEvLocation(ev.location || "");
    setEvDesc(ev.description || "");
    setEvRrule(ev.recurrence_rule || "");
    const mins = ev.reminder_minutes ?? [60];
    setRem60(mins.includes(60));
    setRem30(mins.includes(30));
    setShowNewEvent(true);
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evTitle.trim()) return;

    const startAt = evAllDay
      ? DateTime.fromISO(evDate, { zone: tz }).startOf("day").toISO()!
      : combineDateAndTimeToIso(evDate, evStartTime, tz);
    const endAt = evAllDay
      ? DateTime.fromISO(evDate, { zone: tz }).endOf("day").toISO()!
      : combineDateAndTimeToIso(evDate, evEndTime, tz);

    const reminderMinutes: number[] = [];
    if (rem60) reminderMinutes.push(60);
    if (rem30) reminderMinutes.push(30);

    const payload = {
      title: evTitle.trim(),
      event_type: evType,
      location: evLocation.trim() || null,
      description: evDesc.trim() || null,
      start_at: startAt,
      end_at: endAt,
      is_all_day: evAllDay,
      timezone: tz,
      recurrence_rule: evRrule.trim() || null,
      reminder_minutes: reminderMinutes,
    };

    const res = await fetch(
      editingEventId ? `/api/events/${editingEventId}` : "/api/events",
      {
        method: editingEventId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }
    );

    if (res.ok) {
      setEditingEventId(null);
      setEvTitle("");
      setEvLocation("");
      setEvDesc("");
      setEvRrule("");
      setShowNewEvent(false);
      void loadData();
    }
  };

  const handleDeleteEvent = async (id: string) => {
    await fetch(`/api/events/${id}`, { method: "DELETE" });
    void loadData();
  };

  const handleGoogleSync = async () => {
    setSyncing(true);
    setSyncMsg(null);
    try {
      const res = await fetch("/api/google/sync", { method: "POST" });
      const json = await res.json();
      if (res.ok && json.summary) {
        setSyncMsg(
          `Synced: ${json.summary.pulled} pulled, ${json.summary.pushed} pushed, ${json.summary.deleted} deleted.`
        );
        void loadData();
      } else {
        setSyncMsg(json.error || "Google sync unavailable.");
      }
    } finally {
      setSyncing(false);
    }
  };

  const moveTaskToDate = async (taskId: string, targetIsoDate: string) => {
    await fetch(`/api/tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ due_date: targetIsoDate }),
    });
    setMovingTaskId(null);
    void loadData();
  };

  const handleDropTaskOnDate = async (e: React.DragEvent, targetIsoDate: string) => {
    e.preventDefault();
    const taskId = e.dataTransfer.getData("text/task-id");
    if (!taskId) return;
    await moveTaskToDate(taskId, targetIsoDate);
  };

  const dayInfo = getWeekdayInfo(selectedDate, tz);
  const baseDt = DateTime.fromISO(selectedDate, { zone: tz });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold font-malayalam flex items-center gap-2">
            <CalendarDays className="h-5 w-5 text-teal-700 dark:text-teal-400" />
            Calendar
          </h1>
          <p className="text-xs text-[var(--text-muted)] font-malayalam">
            {dayInfo.formattedDate} • {dayInfo.malayalamDay} ({dayInfo.englishDay})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {googleIntegration?.connected ? (
            <button
              type="button"
              disabled={syncing}
              onClick={handleGoogleSync}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-muted)]"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-teal-700 ${syncing ? "animate-spin" : ""}`} />
              {syncing ? "Syncing..." : "Sync Google"}
            </button>
          ) : (
            <a
              href={integrations?.googleCalendar.configured ? "/api/google/oauth/start" : "/settings"}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-muted)]"
            >
              Connect Google Calendar
            </a>
          )}

          <button
            type="button"
            onClick={openNewEventForm}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white px-3.5 py-1.5 text-xs font-semibold"
          >
            <Plus className="h-3.5 w-3.5" /> New Event / Meeting
          </button>
        </div>
      </div>

      {syncMsg && (
        <div className="rounded-xl border border-teal-600/30 bg-teal-500/10 p-3 text-xs">
          {syncMsg}
        </div>
      )}

      {/* Date Navigation & View Switcher */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleStepDate(-1)}
            className="p-1.5 rounded-lg hover:bg-[var(--bg-muted)]"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1 text-xs font-medium"
          />
          <button
            type="button"
            onClick={() => handleStepDate(1)}
            className="p-1.5 rounded-lg hover:bg-[var(--bg-muted)]"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setSelectedDate(todayIsoDate(tz))}
            className="rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 text-xs font-medium hover:bg-[var(--bg-muted)]"
          >
            Today
          </button>
        </div>

        <div className="flex rounded-lg bg-[var(--bg-muted)] p-0.5">
          {(["week", "month", "day"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              className={`rounded-md px-3 py-1 text-xs font-semibold capitalize ${
                view === v ? "bg-[var(--bg-card)] shadow-xs" : "text-[var(--text-muted)]"
              }`}
            >
              {v}
            </button>
          ))}
        </div>
      </div>

      {/* Create / Edit Event Card */}
      {showNewEvent && (
        <form
          onSubmit={handleSaveEvent}
          className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3"
        >
          <div className="text-sm font-semibold">
            {editingEventId ? "Edit Event / Meeting" : "New Event / Meeting"}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              required
              value={evTitle}
              onChange={(e) => setEvTitle(e.target.value)}
              placeholder="Event title"
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 text-sm font-malayalam"
            />
            <select
              value={evType}
              onChange={(e) => setEvType(e.target.value as EventType)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 text-xs capitalize"
            >
              {EVENT_TYPES.map((et) => (
                <option key={et} value={et}>
                  {et}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={evDate}
              onChange={(e) => setEvDate(e.target.value)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 text-xs"
            />
            <input
              type="text"
              value={evLocation}
              onChange={(e) => setEvLocation(e.target.value)}
              placeholder="Location (optional)"
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={evAllDay}
                onChange={(e) => setEvAllDay(e.target.checked)}
              />
              All-day
            </label>
            {!evAllDay && (
              <>
                <label className="flex items-center gap-1.5">
                  Start:
                  <input
                    type="time"
                    value={evStartTime}
                    onChange={(e) => setEvStartTime(e.target.value)}
                    className="rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1"
                  />
                </label>
                <label className="flex items-center gap-1.5">
                  End:
                  <input
                    type="time"
                    value={evEndTime}
                    onChange={(e) => setEvEndTime(e.target.value)}
                    className="rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1"
                  />
                </label>
              </>
            )}
            <label className="inline-flex items-center gap-1.5">
              <input type="checkbox" checked={rem60} onChange={(e) => setRem60(e.target.checked)} />
              1h reminder
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input type="checkbox" checked={rem30} onChange={(e) => setRem30(e.target.checked)} />
              30m reminder
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              value={evDesc}
              onChange={(e) => setEvDesc(e.target.value)}
              placeholder="Description (optional)"
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 text-xs"
            />
            <select
              value={evRrule}
              onChange={(e) => setEvRrule(e.target.value)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 text-xs"
            >
              <option value="">Does not repeat</option>
              <option value="FREQ=DAILY">Repeat Daily</option>
              <option value="FREQ=WEEKLY">Repeat Weekly</option>
              <option value="FREQ=MONTHLY">Repeat Monthly</option>
            </select>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowNewEvent(false);
                setEditingEventId(null);
              }}
              className="rounded-lg px-3.5 py-1.5 text-xs bg-[var(--bg-muted)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg px-4 py-1.5 text-xs font-semibold bg-teal-700 text-white hover:bg-teal-800"
            >
              {editingEventId ? "Update Event" : "Save Event"}
            </button>
          </div>
        </form>
      )}

      {/* Move Task Date Modal (Touch-friendly mobile alternative to Drag & Drop) */}
      {movingTaskId && (
        <div className="rounded-xl border border-teal-600/40 bg-[var(--bg-card)] p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span>Move selected task to date:</span>
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={moveTargetDate}
              onChange={(e) => setMoveTargetDate(e.target.value)}
              className="rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1"
            />
            <button
              type="button"
              onClick={() => void moveTaskToDate(movingTaskId, moveTargetDate)}
              className="rounded-lg bg-teal-700 text-white px-3 py-1 font-semibold"
            >
              Move
            </button>
            <button
              type="button"
              onClick={() => setMovingTaskId(null)}
              className="rounded-lg bg-[var(--bg-muted)] px-2.5 py-1"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* WEEKLY PLANNER (Monday to Sunday) */}
      {view === "week" && (
        <div className="space-y-4">
          {loading ? (
            <div className="h-48 rounded-2xl bg-[var(--bg-muted)] animate-pulse" />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-7 gap-2.5">
              {daysData.map((day) => {
                const iso = day.dateInfo.isoDate;
                const isSelected = iso === selectedDate;
                return (
                  <div
                    key={iso}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => void handleDropTaskOnDate(e, iso)}
                    className={`rounded-xl border p-3 min-h-[210px] flex flex-col justify-between gap-2 bg-[var(--bg-card)] ${
                      isSelected ? "border-teal-700" : "border-[var(--border-subtle)]"
                    }`}
                  >
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() => setSelectedDate(iso)}
                        className="w-full flex items-center justify-between border-b border-[var(--border-subtle)] pb-1.5 text-left"
                      >
                        <span className="text-xs font-semibold">{day.dateInfo.englishDay.slice(0, 3)}</span>
                        <span className="text-[11px] text-[var(--text-muted)]">
                          {day.dateInfo.formattedDate.slice(0, 5)}
                        </span>
                      </button>

                      {/* Meetings & Appointments (Click to edit) */}
                      {day.events.map((ev) => (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={() => openEditEventForm(ev)}
                          title="Click to edit event"
                          className="w-full text-left rounded-lg border border-teal-700/20 bg-teal-700/10 hover:bg-teal-700/15 px-2 py-1 text-[11px] space-y-0.5 transition-colors"
                        >
                          <div className="font-semibold truncate">{ev.title}</div>
                          <div className="text-[10px] text-[var(--text-muted)]">
                            {ev.is_all_day ? "All Day" : formatTime12h(ev.start_at, tz)}
                          </div>
                        </button>
                      ))}

                      {/* Tasks (draggable + Move action) */}
                      {day.tasks.map((tk) => (
                        <div
                          key={tk.id}
                          draggable={tk.recurrence === "none"}
                          onDragStart={(e) => e.dataTransfer.setData("text/task-id", tk.id)}
                          className={`rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1 text-[11px] flex items-center justify-between gap-1 ${
                            tk.completed_on_target_date ? "opacity-60 line-through" : ""
                          }`}
                        >
                          <span className="flex items-center gap-1 min-w-0">
                            {tk.recurrence === "none" && (
                              <GripVertical className="h-3 w-3 text-[var(--text-muted)] shrink-0 cursor-grab" />
                            )}
                            <span className="truncate font-malayalam">{tk.title}</span>
                          </span>
                          {tk.recurrence === "none" && (
                            <button
                              type="button"
                              onClick={() => {
                                setMovingTaskId(tk.id);
                                setMoveTargetDate(iso);
                              }}
                              title="Move to another date"
                              className="text-[var(--text-muted)] hover:text-teal-700 shrink-0"
                            >
                              <ArrowRightLeft className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>

                    <div className="pt-1.5 border-t border-[var(--border-subtle)] flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                      <span>Pending: {day.pendingCount}</span>
                      <span>Done: {day.completedCount}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* MONTHLY PLANNER */}
      {view === "month" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
            <div className="text-center font-semibold text-sm mb-3">
              {baseDt.toFormat("MMMM yyyy")}
            </div>
            <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-medium text-[var(--text-muted)] mb-2">
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
                <div key={d}>{d}</div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {daysData.map((day) => {
                const iso = day.dateInfo.isoDate;
                const dt = DateTime.fromISO(iso, { zone: tz });
                const inMonth = dt.month === baseDt.month;
                return (
                  <div
                    key={iso}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => void handleDropTaskOnDate(e, iso)}
                    onClick={() => {
                      setSelectedDate(iso);
                      setView("day");
                    }}
                    className={`min-h-[82px] rounded-lg border p-1.5 cursor-pointer transition-colors ${
                      iso === selectedDate
                        ? "border-teal-700 bg-teal-500/5"
                        : "border-[var(--border-subtle)] bg-[var(--bg-app)]"
                    } ${inMonth ? "" : "opacity-40"}`}
                  >
                    <div className="text-[11px] font-semibold mb-1">{dt.day}</div>
                    <div className="space-y-0.5">
                      {day.events.slice(0, 2).map((ev) => (
                        <div
                          key={ev.id}
                          className="truncate rounded bg-teal-700/15 text-teal-800 dark:text-teal-300 px-1 text-[10px]"
                        >
                          {ev.title}
                        </div>
                      ))}
                      {day.tasks.slice(0, 2).map((tk) => (
                        <div
                          key={tk.id}
                          draggable={tk.recurrence === "none"}
                          onDragStart={(e) => e.dataTransfer.setData("text/task-id", tk.id)}
                          className="truncate rounded bg-[var(--bg-muted)] px-1 text-[10px]"
                        >
                          {tk.title}
                        </div>
                      ))}
                      {day.events.length + day.tasks.length > 4 && (
                        <div className="text-[9px] text-[var(--text-muted)]">
                          +{day.events.length + day.tasks.length - 4} more
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {futurePlans.length > 0 && (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Future Plans, Deadlines & Recurring Activities
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {futurePlans.slice(0, 12).map((fp) => (
                  <div
                    key={fp.id}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 flex items-center justify-between text-xs"
                  >
                    <span className="font-medium font-malayalam truncate">{fp.title}</span>
                    <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                      {fp.recurrence !== "none"
                        ? fp.recurrence
                        : fp.due_date
                        ? formatDDMMYYYY(fp.due_date, tz)
                        : ""}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* DAY VIEW */}
      {view === "day" && (
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
          <div className="text-sm font-semibold">Chronological Schedule</div>
          {loading ? (
            <div className="h-32 rounded-xl bg-[var(--bg-muted)] animate-pulse" />
          ) : timeline.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-8 text-center">
              Nothing scheduled on {formatDDMMYYYY(selectedDate, tz)}.
            </p>
          ) : (
            <div className="space-y-2">
              {timeline.map((item) => {
                const ev = item.kind === "event" ? (item.meta.event as CalendarEvent) : null;
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="shrink-0 text-xs font-semibold tabular-nums px-2 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)]">
                        {item.timeLabel}
                      </span>
                      <div className="min-w-0">
                        <div
                          className={`text-sm font-medium font-malayalam flex items-center gap-1.5 ${
                            item.completed ? "line-through text-[var(--text-muted)]" : ""
                          }`}
                        >
                          {item.completed ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                          ) : (
                            <Circle className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
                          )}
                          <span className="truncate">{item.title}</span>
                        </div>
                        {item.subtitle && (
                          <div className="text-xs text-[var(--text-muted)] truncate flex items-center gap-1">
                            {ev?.location && <MapPin className="h-3 w-3" />}
                            {item.subtitle}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {ev?.google_event_id && (
                        <span className="rounded bg-sky-500/10 text-sky-700 dark:text-sky-300 px-2 py-0.5 text-[10px] font-medium">
                          Google
                        </span>
                      )}
                      <span className="rounded bg-[var(--bg-muted)] px-2 py-0.5 text-[10px] capitalize">
                        {item.kind}
                      </span>
                      {ev && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditEventForm(ev)}
                            title="Edit event"
                            className="p-1 text-[var(--text-muted)] hover:text-teal-700 hover:bg-teal-700/10 rounded"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteEvent(ev.id)}
                            title="Delete event"
                            className="p-1 text-rose-600 hover:bg-rose-500/10 rounded"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
