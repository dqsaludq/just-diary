"use client";

import React, { useCallback, useEffect, useState } from "react";
import { DateTime } from "luxon";
import {
  Flame,
  Plus,
  CheckCircle2,
  Circle,
  Trash2,
  Award,
  AlertCircle,
  Edit3,
} from "lucide-react";
import { useApp } from "@/components/providers/AppProvider";
import { DEFAULT_TIMEZONE, todayIsoDate } from "@/lib/datetime";
import type { Habit, HabitFrequency, HabitRecurrenceType } from "@/types/database";
import type { HabitStats } from "@/lib/habits/recurrence";

interface EnrichedHabit extends Habit {
  completedDates: string[];
  stats: HabitStats;
}

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const HABIT_CATEGORIES = [
  "Reading",
  "Exercise",
  "Learning",
  "Personal routines",
  "Weekly planning",
  "Weekly review",
  "Business review",
  "Financial review",
  "Monthly goals",
  "Financial planning",
  "Monthly performance review",
  "Custom",
];

export default function HabitsPage() {
  const { profile } = useApp();
  const tz = profile?.timezone || DEFAULT_TIMEZONE;

  const [habits, setHabits] = useState<EnrichedHabit[]>([]);
  const [todayIso, setTodayIso] = useState(todayIsoDate(tz));
  const [tab, setTab] = useState<"all" | "daily" | "weekly" | "monthly" | "custom">("all");
  const [loading, setLoading] = useState(true);

  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Personal routines");
  const [frequency, setFrequency] = useState<HabitFrequency>("daily");
  const [recurrenceType, setRecurrenceType] = useState<HabitRecurrenceType>("every_day");
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([0]); // Default Sunday
  const [dayOfMonth, setDayOfMonth] = useState<number>(1);
  const [intervalDays, setIntervalDays] = useState<number>(2);
  const [targetTime, setTargetTime] = useState("");
  const [editingHabitId, setEditingHabitId] = useState<string | null>(null);
  const [editHabitTitle, setEditHabitTitle] = useState("");
  const [editHabitTime, setEditHabitTime] = useState("");

  const loadHabits = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/habits", { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        setHabits(json.habits ?? []);
        if (json.todayIso) setTodayIso(json.todayIso);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHabits();
  }, [loadHabits]);

  const handleCreateHabit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    const res = await fetch("/api/habits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: title.trim(),
        category,
        frequency,
        recurrence_type: recurrenceType,
        days_of_week: recurrenceType === "selected_days" || recurrenceType === "every_week" ? daysOfWeek : [],
        day_of_month: recurrenceType === "every_month" ? dayOfMonth : null,
        interval_days: recurrenceType === "custom_interval" ? intervalDays : null,
        target_time: targetTime || null,
      }),
    });
    if (res.ok) {
      setTitle("");
      setShowForm(false);
      void loadHabits();
    }
  };

  // Explicit user action only — habits are NEVER auto-completed!
  const handleToggleDate = async (habitId: string, isoDate: string, currentlyDone: boolean) => {
    await fetch(`/api/habits/${habitId}/toggle`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ completed_date: isoDate, completed: !currentlyDone }),
    });
    void loadHabits();
  };

  const handleDelete = async (id: string) => {
    await fetch(`/api/habits/${id}`, { method: "DELETE" });
    void loadHabits();
  };

  const handleSaveHabitEdit = async (id: string) => {
    if (!editHabitTitle.trim()) return;
    await fetch(`/api/habits/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: editHabitTitle.trim(),
        reminder_time: editHabitTime || null,
        reminder_enabled: Boolean(editHabitTime),
      }),
    });
    setEditingHabitId(null);
    void loadHabits();
  };

  const calcBucketProgress = (freq: HabitFrequency) => {
    const items = habits.filter((h) => h.frequency === freq);
    if (items.length === 0) return 0;
    const sum = items.reduce((acc, h) => acc + h.stats.adherenceRate30Days, 0);
    return Math.round(sum / items.length);
  };

  const toggleWeekdayChip = (dow: number) => {
    setDaysOfWeek((prev) =>
      prev.includes(dow) ? prev.filter((d) => d !== dow) : [...prev, dow].sort()
    );
  };

  const filtered = tab === "all" ? habits : habits.filter((h) => h.frequency === tab);

  // Last 14 days strip for visual completion calendar
  const last14Days = Array.from({ length: 14 }, (_, idx) => {
    const dt = DateTime.fromISO(todayIso, { zone: tz }).minus({ days: 13 - idx });
    return {
      iso: dt.toISODate()!,
      dayNum: dt.day,
      label: dt.toFormat("ccc").slice(0, 1),
    };
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold font-malayalam flex items-center gap-2">
            <Flame className="h-6 w-6 text-orange-500" />
            Habit Tracker
          </h1>
          <p className="text-sm text-[var(--text-muted)] font-malayalam">
            Daily, Weekly, and Monthly routines with streaks and missed tracking.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white px-3.5 py-2 text-xs font-semibold"
        >
          <Plus className="h-4 w-4" /> New Habit
        </button>
      </div>

      {/* Daily / Weekly / Monthly Progress Summary */}
      <div className="grid grid-cols-3 gap-3 text-xs">
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3">
          <div className="text-[var(--text-muted)]">Daily Progress</div>
          <div className="text-lg font-semibold mt-0.5">{calcBucketProgress("daily")}%</div>
        </div>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3">
          <div className="text-[var(--text-muted)]">Weekly Progress</div>
          <div className="text-lg font-semibold mt-0.5">{calcBucketProgress("weekly")}%</div>
        </div>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3">
          <div className="text-[var(--text-muted)]">Monthly Progress</div>
          <div className="text-lg font-semibold mt-0.5">{calcBucketProgress("monthly")}%</div>
        </div>
      </div>

      {/* Frequency Tabs */}
      <div className="flex flex-wrap gap-1.5">
        {(["all", "daily", "weekly", "monthly", "custom"] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setTab(f)}
            className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold capitalize ${
              tab === f
                ? "bg-teal-700 text-white"
                : "bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-muted)]"
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      {showForm && (
        <form
          onSubmit={handleCreateHabit}
          className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Habit name (e.g., ആഴ്ചയിലെ കാര്യങ്ങൾ റിവ്യൂ)"
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 text-sm font-malayalam"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 text-sm"
            >
              {HABIT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-[var(--text-muted)] block">Frequency Bucket</span>
              <select
                value={frequency}
                onChange={(e) => {
                  const f = e.target.value as HabitFrequency;
                  setFrequency(f);
                  if (f === "daily") setRecurrenceType("every_day");
                  else if (f === "weekly") setRecurrenceType("every_week");
                  else if (f === "monthly") setRecurrenceType("every_month");
                  else setRecurrenceType("custom_interval");
                }}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-2 capitalize"
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="custom">Custom</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[var(--text-muted)] block">Recurrence Rule</span>
              <select
                value={recurrenceType}
                onChange={(e) => setRecurrenceType(e.target.value as HabitRecurrenceType)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-2"
              >
                <option value="every_day">Every Day</option>
                <option value="selected_days">Selected Days of Week</option>
                <option value="every_week">Every Week</option>
                <option value="every_month">Every Month</option>
                <option value="custom_interval">Custom Interval (N days)</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[var(--text-muted)] block">Target Time (optional)</span>
              <input
                type="time"
                value={targetTime}
                onChange={(e) => setTargetTime(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1.5"
              />
            </label>
          </div>

          {(recurrenceType === "selected_days" || recurrenceType === "every_week") && (
            <div className="flex flex-wrap gap-1.5 items-center text-xs">
              <span className="text-[var(--text-muted)] mr-1">Days:</span>
              {WEEKDAY_SHORT.map((label, idx) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => toggleWeekdayChip(idx)}
                  className={`rounded-lg px-2.5 py-1 font-semibold ${
                    daysOfWeek.includes(idx)
                      ? "bg-teal-700 text-white"
                      : "bg-[var(--bg-muted)] text-[var(--text-muted)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {recurrenceType === "every_month" && (
            <div className="flex items-center gap-2 text-xs">
              <span>Day of month:</span>
              <input
                type="number"
                min={1}
                max={31}
                value={dayOfMonth}
                onChange={(e) => setDayOfMonth(Number(e.target.value))}
                className="w-20 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1"
              />
            </div>
          )}

          {recurrenceType === "custom_interval" && (
            <div className="flex items-center gap-2 text-xs">
              <span>Repeat every</span>
              <input
                type="number"
                min={1}
                max={365}
                value={intervalDays}
                onChange={(e) => setIntervalDays(Number(e.target.value))}
                className="w-20 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1"
              />
              <span>day(s)</span>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-xl px-3.5 py-2 text-xs bg-[var(--bg-muted)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl px-4 py-2 text-xs font-semibold bg-teal-700 text-white hover:bg-teal-800"
            >
              Create Habit
            </button>
          </div>
        </form>
      )}

      {/* Habits List */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-28 rounded-2xl bg-[var(--bg-muted)] animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] p-10 text-center text-sm text-[var(--text-muted)]">
          No habits configured in this category yet.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((habit) => {
            const doneSet = new Set(habit.completedDates);
            return (
              <div
                key={habit.id}
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        void handleToggleDate(habit.id, todayIso, habit.stats.completedToday)
                      }
                      className="mt-0.5 shrink-0"
                      aria-label="Mark habit complete for today"
                    >
                      {habit.stats.completedToday ? (
                        <CheckCircle2 className="h-6 w-6 text-emerald-600" />
                      ) : (
                        <Circle className="h-6 w-6 text-[var(--text-muted)] hover:text-teal-600" />
                      )}
                    </button>

                    <div>
                      {editingHabitId === habit.id ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={editHabitTitle}
                            onChange={(e) => setEditHabitTitle(e.target.value)}
                            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1 text-sm font-malayalam"
                          />
                          <input
                            type="time"
                            value={editHabitTime}
                            onChange={(e) => setEditHabitTime(e.target.value)}
                            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => void handleSaveHabitEdit(habit.id)}
                            className="rounded-lg bg-teal-700 text-white px-2.5 py-1 text-xs font-medium"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingHabitId(null)}
                            className="rounded-lg bg-[var(--bg-muted)] px-2.5 py-1 text-xs"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <h3 className="font-bold text-base font-malayalam">{habit.title}</h3>
                      )}
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)] mt-1">
                        <span className="rounded-md bg-[var(--bg-muted)] px-2 py-0.5 font-medium">
                          {habit.category}
                        </span>
                        <span className="capitalize">{habit.frequency}</span>
                        {habit.reminder_time && <span>Reminder: {habit.reminder_time.slice(0, 5)}</span>}
                        {habit.stats.dueToday && !habit.stats.completedToday && (
                          <span className="text-amber-600 font-semibold">Due Today</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-3 text-xs">
                      <span className="inline-flex items-center gap-1 rounded-xl bg-orange-500/15 text-orange-600 dark:text-orange-300 px-2.5 py-1 font-bold">
                        <Flame className="h-3.5 w-3.5" /> {habit.stats.currentStreak} streak
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-xl bg-teal-500/15 text-teal-700 dark:text-teal-300 px-2.5 py-1 font-semibold">
                        <Award className="h-3.5 w-3.5" /> {habit.stats.adherenceRate30Days}% (30d)
                      </span>
                      {habit.stats.missedCount30Days > 0 && (
                        <span className="inline-flex items-center gap-1 text-rose-600 font-medium">
                          <AlertCircle className="h-3.5 w-3.5" /> {habit.stats.missedCount30Days} missed
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setEditingHabitId(habit.id);
                        setEditHabitTitle(habit.title);
                        setEditHabitTime(habit.reminder_time ? habit.reminder_time.slice(0, 5) : "");
                      }}
                      className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-muted)]"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(habit.id)}
                      className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-500/10"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* 14-day Interactive Completion History */}
                <div className="flex items-center justify-between gap-1 overflow-x-auto pt-1">
                  {last14Days.map((d) => {
                    const isDone = doneSet.has(d.iso);
                    return (
                      <button
                        key={d.iso}
                        type="button"
                        onClick={() => void handleToggleDate(habit.id, d.iso, isDone)}
                        title={`${d.iso} — click to toggle`}
                        className={`flex flex-col items-center justify-center rounded-xl px-2 py-1.5 min-w-[36px] border text-[11px] transition-colors ${
                          isDone
                            ? "bg-emerald-600 text-white border-emerald-600"
                            : "bg-[var(--bg-app)] border-[var(--border-subtle)] text-[var(--text-muted)] hover:border-teal-500"
                        }`}
                      >
                        <span className="text-[9px] opacity-80">{d.label}</span>
                        <span className="font-bold">{d.dayNum}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
