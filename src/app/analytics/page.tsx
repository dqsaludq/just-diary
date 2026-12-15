"use client";

import React, { useCallback, useEffect, useState } from "react";
import { DateTime } from "luxon";
import {
  BarChart3,
  CheckCircle2,
  Flame,
  AlertTriangle,
  CalendarCheck,
  Clock,
} from "lucide-react";
import { useApp } from "@/components/providers/AppProvider";
import { DEFAULT_TIMEZONE, formatDDMMYYYY, todayIsoDate } from "@/lib/datetime";

interface AnalyticsResponse {
  range: { from: string; to: string };
  summary: {
    dailyTaskCompletionRate: number;
    weeklyTaskCompletionRate: number;
    monthlyProductivity: number;
    habitCompletionPercentage: number;
    currentHabitStreak: number;
    missedTasks: number;
    completedMeetings: number;
    upcomingDeadlines: number;
  };
  dailySeries: Array<{
    date: string;
    tasksCompleted: number;
    tasksTotal: number;
    habitsCompleted: number;
    habitsDue: number;
  }>;
  heatmap: Array<{ date: string; count: number }>;
}

export default function AnalyticsPage() {
  const { profile } = useApp();
  const tz = profile?.timezone || DEFAULT_TIMEZONE;
  const today = todayIsoDate(tz);

  const [fromDate, setFromDate] = useState(
    DateTime.fromISO(today, { zone: tz }).minus({ days: 29 }).toISODate()!
  );
  const [toDate, setToDate] = useState(today);
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/analytics?from=${fromDate}&to=${toDate}`, {
        cache: "no-store",
      });
      if (res.ok) {
        setData(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const applyPresetDays = (days: number) => {
    const end = todayIsoDate(tz);
    const start = DateTime.fromISO(end, { zone: tz })
      .minus({ days: days - 1 })
      .toISODate()!;
    setFromDate(start);
    setToDate(end);
  };

  const s = data?.summary;
  const maxBar = Math.max(
    1,
    ...(data?.dailySeries.map((d) => Math.max(d.tasksTotal, d.habitsDue, d.tasksCompleted + d.habitsCompleted)) ?? [1])
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold font-malayalam flex items-center gap-2">
            <BarChart3 className="h-6 w-6 text-teal-600" />
            Productivity Analytics
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            Real metrics from your tasks, meetings, diary, and habit completions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {[7, 30, 90].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => applyPresetDays(d)}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-1.5 font-semibold hover:bg-[var(--bg-muted)]"
            >
              {d}d
            </button>
          ))}
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5"
          />
          <span>to</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5"
          />
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-[var(--bg-muted)] animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricCard
              label="Daily Task Completion"
              value={`${s?.dailyTaskCompletionRate ?? 0}%`}
              icon={<CheckCircle2 className="h-4 w-4 text-teal-600" />}
            />
            <MetricCard
              label="Weekly Task Rate"
              value={`${s?.weeklyTaskCompletionRate ?? 0}%`}
              icon={<CheckCircle2 className="h-4 w-4 text-emerald-600" />}
            />
            <MetricCard
              label="Range Productivity"
              value={`${s?.monthlyProductivity ?? 0}%`}
              icon={<BarChart3 className="h-4 w-4 text-sky-600" />}
            />
            <MetricCard
              label="Habit Completion (30d)"
              value={`${s?.habitCompletionPercentage ?? 0}%`}
              icon={<Flame className="h-4 w-4 text-orange-500" />}
            />
            <MetricCard
              label="Current Habit Streak"
              value={`${s?.currentHabitStreak ?? 0}`}
              icon={<Flame className="h-4 w-4 text-amber-500" />}
            />
            <MetricCard
              label="Missed / Overdue Tasks"
              value={`${s?.missedTasks ?? 0}`}
              icon={<AlertTriangle className="h-4 w-4 text-rose-500" />}
            />
            <MetricCard
              label="Completed Meetings"
              value={`${s?.completedMeetings ?? 0}`}
              icon={<CalendarCheck className="h-4 w-4 text-indigo-500" />}
            />
            <MetricCard
              label="Upcoming Deadlines (7d)"
              value={`${s?.upcomingDeadlines ?? 0}`}
              icon={<Clock className="h-4 w-4 text-amber-600" />}
            />
          </div>

          {/* Daily Completion Bar Chart */}
          <section className="rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-sm">Daily Task & Habit Completions</h2>
              <div className="flex items-center gap-4 text-xs text-[var(--text-muted)]">
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-teal-600" /> Tasks Done
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-amber-500" /> Habits Done
                </span>
              </div>
            </div>

            <div className="h-48 flex items-end gap-1.5 overflow-x-auto pb-2">
              {(data?.dailySeries ?? []).map((day) => {
                const taskH = Math.round((day.tasksCompleted / maxBar) * 100);
                const habitH = Math.round((day.habitsCompleted / maxBar) * 100);
                return (
                  <div
                    key={day.date}
                    title={`${formatDDMMYYYY(day.date, tz)}: ${day.tasksCompleted}/${day.tasksTotal} tasks, ${day.habitsCompleted}/${day.habitsDue} habits`}
                    className="flex-1 min-w-[16px] flex flex-col items-center gap-1"
                  >
                    <div className="w-full h-36 flex items-end justify-center gap-0.5">
                      <div
                        className="w-2.5 rounded-t bg-teal-600 transition-all"
                        style={{ height: `${Math.max(day.tasksCompleted > 0 ? 8 : 2, taskH)}%` }}
                      />
                      <div
                        className="w-2.5 rounded-t bg-amber-500 transition-all"
                        style={{ height: `${Math.max(day.habitsCompleted > 0 ? 8 : 2, habitH)}%` }}
                      />
                    </div>
                    <span className="text-[9px] text-[var(--text-muted)]">
                      {day.date.slice(8)}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 90-Day Activity Heatmap */}
          <section className="rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-sm">90-Day Activity Heatmap</h2>
              <span className="text-xs text-[var(--text-muted)]">
                Diary + Tasks + Habits completed
              </span>
            </div>
            <div className="grid grid-cols-15 sm:grid-cols-18 md:grid-cols-30 gap-1.5">
              {(data?.heatmap ?? []).map((cell) => {
                const bg =
                  cell.count === 0
                    ? "bg-[var(--bg-muted)]"
                    : cell.count <= 2
                    ? "bg-teal-300 dark:bg-teal-900"
                    : cell.count <= 4
                    ? "bg-teal-500 dark:bg-teal-700"
                    : "bg-teal-700 dark:bg-teal-500";
                return (
                  <div
                    key={cell.date}
                    title={`${formatDDMMYYYY(cell.date, tz)}: ${cell.count} actions`}
                    className={`h-4 w-full rounded-sm ${bg}`}
                  />
                );
              })}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function MetricCard({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 space-y-2">
      <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
        <span>{label}</span>
        {icon}
      </div>
      <div className="text-2xl font-bold">{value}</div>
    </div>
  );
}
