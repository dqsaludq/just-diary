"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CheckSquare,
  Plus,
  CheckCircle2,
  Circle,
  Trash2,
  Clock,
  Mic,
  Repeat,
  UserCheck,
  History,
} from "lucide-react";
import { useApp } from "@/components/providers/AppProvider";
import {
  TASK_CATEGORIES,
  TASK_PRIORITIES,
  TASK_RECURRENCES,
} from "@/lib/validation/schemas";
import {
  DEFAULT_TIMEZONE,
  formatDDMMYYYY,
  formatTime12h,
  todayIsoDate,
} from "@/lib/datetime";
import type {
  Contact,
  Task,
  TaskCategory,
  TaskPriority,
  TaskRecurrence,
} from "@/types/database";

const VIEWS = [
  { id: "today", label: "Today's Tasks" },
  { id: "upcoming", label: "Upcoming Tasks" },
  { id: "daily", label: "Daily Tasks" },
  { id: "weekly", label: "Weekly Tasks" },
  { id: "monthly", label: "Monthly Tasks" },
  { id: "completed", label: "Completed Tasks" },
] as const;

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function TasksPage() {
  const { profile, setQuickVoiceOpen } = useApp();
  const tz = profile?.timezone || DEFAULT_TIMEZONE;

  const [view, setView] = useState<(typeof VIEWS)[number]["id"]>("today");
  const [categoryFilter, setCategoryFilter] = useState<string>("All");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [todayIso, setTodayIso] = useState(todayIsoDate(tz));
  const [dailyProgress, setDailyProgress] = useState({ total: 0, completed: 0, percentage: 0 });
  const [loading, setLoading] = useState(true);

  // Create form
  const [showForm, setShowForm] = useState(false);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<TaskCategory>("Personal");
  const [startDate, setStartDate] = useState(todayIsoDate(tz));
  const [dueDate, setDueDate] = useState(todayIsoDate(tz));
  const [dueTime, setDueTime] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [recurrence, setRecurrence] = useState<TaskRecurrence>("none");
  const [weeklyDays, setWeeklyDays] = useState<number[]>([1, 4]); // Mon & Thu
  const [monthlyDay, setMonthlyDay] = useState<number>(1);
  const [monthlyPattern, setMonthlyPattern] = useState<"date" | "last_day">("date");
  const [customInterval, setCustomInterval] = useState<number>(3);
  const [assignedToName, setAssignedToName] = useState("");
  const [reminderLeadMins, setReminderLeadMins] = useState<number>(60);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ view });
      if (categoryFilter !== "All") params.set("category", categoryFilter);
      const [tasksRes, contactsRes] = await Promise.all([
        fetch(`/api/tasks?${params.toString()}`, { cache: "no-store" }),
        fetch("/api/contacts", { cache: "no-store" }),
      ]);
      if (tasksRes.ok) {
        const json = await tasksRes.json();
        setTasks(json.tasks ?? []);
        if (json.todayIso) setTodayIso(json.todayIso);
        if (json.dailyProgress) setDailyProgress(json.dailyProgress);
      }
      if (contactsRes.ok) {
        const cj = await contactsRes.json();
        setContacts(cj.contacts ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, view]);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    const recurrenceConfig: Record<string, unknown> = {};
    if (recurrence === "weekly") recurrenceConfig.daysOfWeek = weeklyDays;
    else if (recurrence === "monthly") {
      recurrenceConfig.monthlyPattern = monthlyPattern;
      if (monthlyPattern === "date") recurrenceConfig.dayOfMonth = monthlyDay;
    } else if (recurrence === "custom") {
      recurrenceConfig.intervalDays = customInterval;
    }

    const matchedContact = contacts.find(
      (c) => c.name.trim().toLowerCase() === assignedToName.trim().toLowerCase()
    );

    const res = await fetch("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: title.trim(),
        description: description.trim() || null,
        category,
        start_date: startDate || null,
        due_date: recurrence === "none" ? dueDate || null : startDate || todayIso,
        due_time: dueTime || null,
        priority,
        recurrence,
        recurrence_config: recurrenceConfig,
        reminder_minutes: reminderLeadMins >= 0 ? [reminderLeadMins] : [],
        assigned_to_name: assignedToName.trim() || null,
        assigned_to_contact_id: matchedContact?.id ?? null,
        commitment_type: assignedToName.trim() ? "assigned_to_other" : "self",
      }),
    });
    if (res.ok) {
      setTitle("");
      setDescription("");
      setDueTime("");
      setAssignedToName("");
      setShowForm(false);
      void loadTasks();
    }
  };

  const handleToggleTask = async (task: Task) => {
    const targetOccurrence = todayIso;
    if (task.recurrence !== "none") {
      await fetch(`/api/tasks/${task.id}/toggle-occurrence`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          occurrence_date: targetOccurrence,
          completed: !task.completed_on_target_date,
        }),
      });
    } else {
      const nextStatus = task.status === "completed" ? "pending" : "completed";
      await fetch(`/api/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
    }
    void loadTasks();
  };

  const handleStatusChange = async (taskId: string, status: Task["status"]) => {
    await fetch(`/api/tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    void loadTasks();
  };

  const handleDelete = async (taskId: string) => {
    await fetch(`/api/tasks/${taskId}`, { method: "DELETE" });
    void loadTasks();
  };

  const toggleWeeklyDay = (dow: number) => {
    setWeeklyDays((prev) =>
      prev.includes(dow) ? prev.filter((d) => d !== dow) : [...prev, dow].sort()
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold font-malayalam flex items-center gap-2">
            <CheckSquare className="h-5 w-5 text-teal-700 dark:text-teal-400" />
            Tasks
          </h1>
          <p className="text-xs text-[var(--text-muted)]">
            Today: <strong>{dailyProgress.percentage}%</strong> ({dailyProgress.completed}/
            {dailyProgress.total} completed)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setQuickVoiceOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-muted)]"
          >
            <Mic className="h-3.5 w-3.5 text-teal-700" /> Voice
          </button>
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white px-3.5 py-1.5 text-xs font-semibold"
          >
            <Plus className="h-3.5 w-3.5" /> New Task
          </button>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="h-1.5 w-full rounded-full bg-[var(--bg-muted)] overflow-hidden">
        <div
          className="h-full rounded-full bg-teal-700 transition-all"
          style={{ width: `${dailyProgress.percentage}%` }}
        />
      </div>

      {/* 6 Task Views + Category Filter */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setView(v.id)}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                view === v.id
                  ? "bg-teal-700 text-white"
                  : "border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-main)]"
              }`}
            >
              {v.label}
            </button>
          ))}
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
        >
          <option value="All">All Categories</option>
          {TASK_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {/* Task Creation Form */}
      {showForm && (
        <form
          onSubmit={handleCreateTask}
          className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Task name (Malayalam or English)"
              className="sm:col-span-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 text-sm font-malayalam"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as TaskCategory)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 text-xs"
            >
              {TASK_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Description (optional)"
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 text-xs font-malayalam"
          />

          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
            <label className="space-y-1">
              <span className="text-[var(--text-muted)] block">Start Date</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1.5"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--text-muted)] block">Due Date</span>
              <input
                type="date"
                disabled={recurrence !== "none"}
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1.5 disabled:opacity-50"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--text-muted)] block">Time</span>
              <input
                type="time"
                value={dueTime}
                onChange={(e) => setDueTime(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1.5"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--text-muted)] block">Priority</span>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1.5 capitalize"
              >
                {TASK_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[var(--text-muted)] block">Recurrence</span>
              <select
                value={recurrence}
                onChange={(e) => setRecurrence(e.target.value as TaskRecurrence)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1.5 capitalize"
              >
                {TASK_RECURRENCES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[var(--text-muted)] block">Assigned Person</span>
              <input
                type="text"
                list="task-contacts-datalist"
                value={assignedToName}
                onChange={(e) => setAssignedToName(e.target.value)}
                placeholder="Optional"
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1.5"
              />
              <datalist id="task-contacts-datalist">
                {contacts.map((c) => (
                  <option key={c.id} value={c.name} />
                ))}
              </datalist>
            </label>
          </div>

          {recurrence === "weekly" && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-[var(--text-muted)]">Repeat on:</span>
              {WEEKDAY_LABELS.map((lbl, dow) => (
                <button
                  key={lbl}
                  type="button"
                  onClick={() => toggleWeeklyDay(dow)}
                  className={`rounded-lg px-2.5 py-1 font-medium ${
                    weeklyDays.includes(dow)
                      ? "bg-teal-700 text-white"
                      : "bg-[var(--bg-muted)] text-[var(--text-muted)]"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          )}

          {recurrence === "monthly" && (
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <select
                value={monthlyPattern}
                onChange={(e) => setMonthlyPattern(e.target.value as "date" | "last_day")}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1"
              >
                <option value="date">Day of Month</option>
                <option value="last_day">Last Day of Month</option>
              </select>
              {monthlyPattern === "date" && (
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={monthlyDay}
                  onChange={(e) => setMonthlyDay(Number(e.target.value))}
                  className="w-20 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1"
                />
              )}
            </div>
          )}

          {recurrence === "custom" && (
            <div className="flex items-center gap-2 text-xs">
              <span>Repeat every</span>
              <input
                type="number"
                min={1}
                max={365}
                value={customInterval}
                onChange={(e) => setCustomInterval(Number(e.target.value))}
                className="w-20 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1"
              />
              <span>day(s)</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <label className="flex items-center gap-2 text-xs">
              <span className="text-[var(--text-muted)]">Reminder:</span>
              <select
                value={reminderLeadMins}
                onChange={(e) => setReminderLeadMins(Number(e.target.value))}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1"
              >
                <option value={-1}>No reminder</option>
                <option value={0}>At scheduled time</option>
                <option value={30}>30 minutes before</option>
                <option value={60}>1 hour before</option>
              </select>
            </label>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="rounded-lg px-3.5 py-1.5 text-xs bg-[var(--bg-muted)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg px-4 py-1.5 text-xs font-semibold bg-teal-700 text-white hover:bg-teal-800"
              >
                Create Task
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Task List */}
      {loading ? (
        <div className="space-y-2.5">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-16 rounded-xl bg-[var(--bg-muted)] animate-pulse" />
          ))}
        </div>
      ) : tasks.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-card)] p-8 text-center text-sm text-[var(--text-muted)]">
          No tasks in this view.
        </div>
      ) : (
        <div className="space-y-2">
          {tasks.map((task) => {
            const isRecurring = task.recurrence !== "none";
            const isChecked = isRecurring
              ? Boolean(task.completed_on_target_date)
              : task.status === "completed";

            return (
              <div
                key={task.id}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5 flex flex-wrap items-start justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => void handleToggleTask(task)}
                    className="mt-0.5 shrink-0"
                    aria-label="Toggle task completion"
                  >
                    {isChecked ? (
                      <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                    ) : (
                      <Circle className="h-5 w-5 text-[var(--text-muted)] hover:text-teal-600" />
                    )}
                  </button>

                  <div className="min-w-0 space-y-1">
                    <div
                      className={`font-medium text-sm font-malayalam ${
                        isChecked ? "line-through text-[var(--text-muted)]" : ""
                      }`}
                    >
                      {task.title}
                    </div>
                    {task.description && (
                      <p className="text-xs text-[var(--text-muted)] font-malayalam">
                        {task.description}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                      <span className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5 font-medium">
                        {task.category}
                      </span>
                      {task.due_date && (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {formatDDMMYYYY(task.due_date, tz)}
                          {task.due_time ? ` ${formatTime12h(task.due_time, tz)}` : ""}
                        </span>
                      )}
                      {isRecurring && (
                        <span className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 font-medium">
                          <Repeat className="h-3 w-3" /> {task.recurrence}
                          {task.recurrence === "weekly" &&
                          Array.isArray(task.recurrence_config?.daysOfWeek) &&
                          task.recurrence_config.daysOfWeek.length > 0
                            ? ` (${task.recurrence_config.daysOfWeek
                                .map((d) => WEEKDAY_LABELS[d])
                                .join(", ")})`
                            : ""}
                        </span>
                      )}
                      {isRecurring && task.next_occurrence_date && (
                        <span className="rounded bg-teal-700/10 text-teal-700 dark:text-teal-300 px-1.5 py-0.5 font-medium">
                          Next: {formatDDMMYYYY(task.next_occurrence_date, tz)}
                        </span>
                      )}
                      {!isRecurring && task.status === "overdue" && (
                        <span className="rounded bg-rose-500/10 text-rose-600 px-1.5 py-0.5 font-medium">
                          Overdue
                        </span>
                      )}
                      {task.assigned_to_name && (
                        <span className="inline-flex items-center gap-1 rounded bg-teal-700/10 text-teal-700 dark:text-teal-300 px-1.5 py-0.5 font-medium">
                          <UserCheck className="h-3 w-3" /> {task.assigned_to_name}
                        </span>
                      )}
                    </div>

                    {isRecurring &&
                      task.completion_history &&
                      task.completion_history.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 pt-1 text-[10px] text-[var(--text-muted)]">
                          <History className="h-3 w-3" />
                          <span>Completed dates:</span>
                          {task.completion_history.slice(0, 5).map((ch) => (
                            <span
                              key={ch.id}
                              className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5"
                            >
                              {formatDDMMYYYY(ch.occurrence_date, tz)}
                            </span>
                          ))}
                        </div>
                      )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span
                    className={`rounded px-2 py-0.5 text-[10px] font-semibold capitalize ${
                      task.priority === "urgent" || task.priority === "high"
                        ? "bg-rose-500/10 text-rose-600"
                        : "bg-[var(--bg-muted)] text-[var(--text-muted)]"
                    }`}
                  >
                    {task.priority}
                  </span>

                  {!isRecurring && (
                    <select
                      value={task.status}
                      onChange={(e) =>
                        void handleStatusChange(task.id, e.target.value as Task["status"])
                      }
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1 text-xs capitalize"
                    >
                      <option value="pending">Pending</option>
                      <option value="in_progress">In Progress</option>
                      <option value="completed">Completed</option>
                      <option value="overdue">Overdue</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleDelete(task.id)}
                    className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
