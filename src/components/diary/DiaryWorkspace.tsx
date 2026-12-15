"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { DateTime } from "luxon";
import {
  BookOpen,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Edit3,
  FileText,
  Image as ImageIcon,
  Mic,
  Paperclip,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  Volume2,
  WifiOff,
  X,
  CheckSquare,
} from "lucide-react";
import { useApp } from "@/components/providers/AppProvider";
import { VoiceRecorder, type VoiceTranscriptionPayload } from "@/components/voice/VoiceRecorder";
import {
  DIARY_CATEGORIES,
  DIARY_ENTRY_TYPES,
  TASK_CATEGORIES,
  TASK_PRIORITIES,
} from "@/lib/validation/schemas";
import {
  DEFAULT_TIMEZONE,
  formatDDMMYYYY,
  formatDateTimeReadable,
  getWeekdayInfo,
  todayIsoDate,
} from "@/lib/datetime";
import type { AIActionPlan } from "@/lib/ai/plan-schema";
import type {
  Contact,
  DiaryCategory,
  DiaryEntry,
  DiaryEntryType,
  TaskCategory,
  TaskPriority,
} from "@/types/database";

export function DiaryWorkspace() {
  const { t, language, user, profile, integrations, isLoadingAuth } = useApp();
  const tz = profile?.timezone || DEFAULT_TIMEZONE;

  const [todayIso, setTodayIso] = useState(() => todayIsoDate(tz));
  const [selectedDate, setSelectedDate] = useState(() => todayIsoDate(tz));
  const [showCalendarGrid, setShowCalendarGrid] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(() => todayIsoDate(tz).slice(0, 7));

  const [entries, setEntries] = useState<DiaryEntry[]>([]);
  const [dailySummary, setDailySummary] = useState({
    diaryCount: 0,
    tasksTotal: 0,
    tasksCompleted: 0,
    habitsTotal: 0,
    habitsCompleted: 0,
  });
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(true);
  const [offlineCached, setOfflineCached] = useState(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("All");

  // Active Composer Mode: none | voice | write | task
  const [activePanel, setActivePanel] = useState<"none" | "voice" | "write" | "task">("none");

  // Write Diary / Voice Transcript fields
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [category, setCategory] = useState<DiaryCategory>("Personal");
  const [entryType, setEntryType] = useState<DiaryEntryType>("diary");
  const [voiceRecordingId, setVoiceRecordingId] = useState<string | null>(null);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);

  // AI Extraction Preview state (Requirement 4 & 5: separate past activities vs extracted tasks + allow correction)
  const [aiPreview, setAiPreview] = useState<{
    plan: AIActionPlan;
    rawText: string;
    inputMode: "text" | "voice";
    voiceRecordingId: string | null;
  } | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  // Quick Task modal inside Diary
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDueDate, setTaskDueDate] = useState(() => todayIsoDate(tz));
  const [taskDueTime, setTaskDueTime] = useState("");
  const [taskCategory, setTaskCategory] = useState<TaskCategory>("Personal");
  const [taskPriority, setTaskPriority] = useState<TaskPriority>("medium");
  const [taskAssignee, setTaskAssignee] = useState("");

  // Edit / Audio / Summary state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editContent, setEditContent] = useState("");
  const [editCategory, setEditCategory] = useState<DiaryCategory>("Personal");
  const [audioUrls, setAudioUrls] = useState<Record<string, string>>({});
  const [summarizingId, setSummarizingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Automatic midnight / focus day rollover so today is always current
  useEffect(() => {
    const checkDayRollover = () => {
      const currentToday = todayIsoDate(tz);
      setTodayIso((prevToday) => {
        if (prevToday !== currentToday) {
          setSelectedDate((prevSelected) =>
            prevSelected === prevToday ? currentToday : prevSelected
          );
        }
        return currentToday;
      });
    };
    const interval = setInterval(checkDayRollover, 60_000);
    window.addEventListener("focus", checkDayRollover);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", checkDayRollover);
    };
  }, [tz]);

  // Load auto-saved draft for the active user & date
  useEffect(() => {
    if (!user) return;
    try {
      const raw = localStorage.getItem(`just_diary_draft_${user.id}_${selectedDate}`);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          title?: string;
          content?: string;
          category?: DiaryCategory;
          entryType?: DiaryEntryType;
        };
        setTitle(parsed.title ?? "");
        setContent(parsed.content ?? "");
        if (parsed.category) setCategory(parsed.category);
        if (parsed.entryType) setEntryType(parsed.entryType);
      } else {
        setTitle("");
        setContent("");
      }
    } catch {
      // ignore invalid draft JSON
    }
  }, [selectedDate, user]);

  // Auto-save diary draft continuously while typing or transcribing
  useEffect(() => {
    if (!user) return;
    const key = `just_diary_draft_${user.id}_${selectedDate}`;
    if (!title.trim() && !content.trim()) {
      localStorage.removeItem(key);
      return;
    }
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(
          key,
          JSON.stringify({
            title,
            content,
            category,
            entryType,
            updatedAt: new Date().toISOString(),
          })
        );
      } catch {
        // ignore storage quota failures
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [category, content, entryType, selectedDate, title, user]);

  const loadDiary = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setOfflineCached(false);
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) {
        params.set("q", searchQuery.trim());
      } else {
        params.set("date", selectedDate);
      }
      if (categoryFilter !== "All") {
        params.set("category", categoryFilter);
      }

      const [diaryRes, contactsRes] = await Promise.all([
        fetch(`/api/diary?${params.toString()}`, { cache: "no-store" }),
        fetch("/api/contacts", { cache: "no-store" }),
      ]);

      if (diaryRes.ok) {
        const json = await diaryRes.json();
        const fetched = (json.entries ?? []) as DiaryEntry[];
        setEntries(fetched);
        if (json.todayIso) setTodayIso(json.todayIso);
        if (json.dailySummary) setDailySummary(json.dailySummary);
        if (!searchQuery.trim() && selectedDate === (json.todayIso || todayIso)) {
          localStorage.setItem(
            `just_diary_offline_${user.id}`,
            JSON.stringify({ savedAt: new Date().toISOString(), entries: fetched })
          );
        }
      }
      if (contactsRes.ok) {
        const cj = await contactsRes.json();
        setContacts(cj.contacts ?? []);
      }
    } catch {
      // Safe offline read-only fallback for user's cached diary entries
      const cachedRaw = localStorage.getItem(`just_diary_offline_${user.id}`);
      if (cachedRaw) {
        try {
          const parsed = JSON.parse(cachedRaw) as { entries?: DiaryEntry[] };
          setEntries(parsed.entries ?? []);
          setOfflineCached(true);
        } catch {
          // ignore
        }
      }
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, searchQuery, selectedDate, todayIso, user]);

  useEffect(() => {
    if (!isLoadingAuth) {
      void loadDiary();
    }
  }, [isLoadingAuth, loadDiary]);

  const handleSelectDate = (iso: string) => {
    if (iso > todayIso) {
      setError(t.diary.futureDisabledHint);
      return;
    }
    setError(null);
    setSelectedDate(iso);
    setCalendarMonth(iso.slice(0, 7));
  };

  const handleVoiceReady = (payload: VoiceTranscriptionPayload) => {
    setContent((prev) => (prev ? `${prev}\n${payload.text}` : payload.text));
    setVoiceRecordingId(payload.voiceRecordingId);
    setError(null);
  };

  // AI Separation: Diary vs Future Tasks + Assignees
  const handleAnalyzeWithAI = async () => {
    if (!content.trim()) return;
    setAiLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/ai/process", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: content.trim(),
          input_mode: voiceRecordingId ? "voice" : "text",
          voice_recording_id: voiceRecordingId,
          entry_date: selectedDate,
          commit: false, // Always show preview & allow correction before saving!
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (res.status === 429 || json.quotaExhausted || json.code === "AI_QUOTA_EXHAUSTED") {
          setError(
            "Free Gemini AI quota is exhausted right now. You can still save your diary manually using Save Entry below."
          );
        } else {
          setError(json.error || "AI extraction failed. You can still save directly as a diary entry.");
        }
      } else {
        setAiPreview({
          plan: json.plan as AIActionPlan,
          rawText: content.trim(),
          inputMode: voiceRecordingId ? "voice" : "text",
          voiceRecordingId,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setAiLoading(false);
    }
  };

  const handleCommitAIPlan = async () => {
    if (!aiPreview) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/ai/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plan: aiPreview.plan,
          rawText: aiPreview.rawText,
          inputMode: aiPreview.inputMode,
          voiceRecordingId: aiPreview.voiceRecordingId,
          overrideDiaryDate: selectedDate,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Could not save extracted items.");
      } else {
        const count = (json.createdRecords ?? []).length;
        setStatusNotice(`Saved ${count} item(s) cleanly (diary & extracted tasks linked).`);
        setAiPreview(null);
        setTitle("");
        setContent("");
        setVoiceRecordingId(null);
        if (user) {
          localStorage.removeItem(`just_diary_draft_${user.id}_${selectedDate}`);
        }
        setActivePanel("none");
        void loadDiary();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveManualDiary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim()) return;
    setSaving(true);
    setError(null);

    try {
      const res = await fetch("/api/diary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim() || null,
          content: content.trim(),
          original_transcript: voiceRecordingId ? content.trim() : null,
          category,
          entry_type: entryType,
          entry_date: selectedDate,
          language: profile?.primary_language || "ml",
          voice_recording_id: voiceRecordingId,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Failed to save diary entry.");
        return;
      }

      // Upload attached photos / PDFs if selected
      if (pendingFiles.length > 0 && json.entry?.id) {
        for (const file of pendingFiles) {
          const fd = new FormData();
          fd.append("file", file);
          await fetch(`/api/diary/${json.entry.id}/attachments`, {
            method: "POST",
            body: fd,
          });
        }
      }

      setTitle("");
      setContent("");
      setVoiceRecordingId(null);
      setPendingFiles([]);
      setAiPreview(null);
      if (user) {
        localStorage.removeItem(`just_diary_draft_${user.id}_${selectedDate}`);
      }
      setActivePanel("none");
      setStatusNotice("Diary entry saved.");
      void loadDiary();
    } finally {
      setSaving(false);
    }
  };

  const handleQuickCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const matchedContact = contacts.find(
        (c) => c.name.toLowerCase() === taskAssignee.trim().toLowerCase()
      );
      const res = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: taskTitle.trim(),
          due_date: taskDueDate || null,
          due_time: taskDueTime || null,
          category: taskCategory,
          priority: taskPriority,
          assigned_to_name: taskAssignee.trim() || null,
          assigned_to_contact_id: matchedContact?.id ?? null,
          commitment_type: taskAssignee.trim() ? "assigned_to_other" : "self",
          reminder_minutes: taskDueTime ? [60] : [],
        }),
      });
      if (res.ok) {
        setTaskTitle("");
        setTaskDueTime("");
        setTaskAssignee("");
        setActivePanel("none");
        setStatusNotice("Task added.");
        void loadDiary();
      } else {
        const j = await res.json();
        setError(j.error || "Failed to add task.");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEntry = async (id: string) => {
    const res = await fetch(`/api/diary/${id}`, { method: "DELETE" });
    if (res.ok) void loadDiary();
  };

  const handleSaveEdit = async (id: string) => {
    const res = await fetch(`/api/diary/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: editTitle.trim() || null,
        content: editContent.trim(),
        category: editCategory,
      }),
    });
    if (res.ok) {
      setEditingId(null);
      void loadDiary();
    }
  };

  const handleSummarize = async (id: string) => {
    setSummarizingId(id);
    setError(null);
    try {
      const res = await fetch(`/api/diary/${id}/summarize`, { method: "POST" });
      const json = await res.json();
      if (!res.ok) setError(json.error || "Summarization unavailable.");
      else void loadDiary();
    } finally {
      setSummarizingId(null);
    }
  };

  const handlePlayAudio = async (voiceRecId: string) => {
    if (audioUrls[voiceRecId]) return;
    const res = await fetch(`/api/diary/audio/${voiceRecId}`);
    if (res.ok) {
      const json = await res.json();
      setAudioUrls((prev) => ({ ...prev, [voiceRecId]: json.url }));
    }
  };

  if (!isLoadingAuth && !user) {
    return (
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 sm:p-8 text-center space-y-4 max-w-lg mx-auto mt-8">
        <div className="mx-auto h-12 w-12 rounded-xl bg-teal-700 text-white flex items-center justify-center">
          <BookOpen className="h-6 w-6" />
        </div>
        <h1 className="text-xl font-semibold font-malayalam">
          Just Diary — പേഴ്സണൽ ഡയറി &amp; ടാസ്ക് ആപ്പ്
        </h1>
        <p className="text-xs text-[var(--text-muted)] font-malayalam">
          Sign in to write your daily Malayalam/English diary and organize tasks across phone and laptop.
        </p>
        <div className="flex justify-center gap-3 pt-1">
          <Link
            href="/login"
            className="rounded-lg bg-teal-700 hover:bg-teal-800 text-white px-5 py-2 text-sm font-medium"
          >
            Sign In
          </Link>
          <Link
            href="/signup"
            className="rounded-lg border border-[var(--border-subtle)] px-5 py-2 text-sm font-medium"
          >
            Create Account
          </Link>
        </div>
      </div>
    );
  }

  const dayInfo = getWeekdayInfo(selectedDate, tz);
  const isToday = selectedDate === todayIso;

  // Quick 7-day strip ending at today (or centered near selectedDate without allowing > todayIso)
  const stripEnd = DateTime.fromISO(todayIso, { zone: tz });
  const recent7Days = Array.from({ length: 7 }, (_, i) =>
    stripEnd.minus({ days: 6 - i }).toISODate()!
  );

  // Month Calendar grid (today & past enabled; future dates strictly disabled)
  const monthDt = DateTime.fromISO(`${calendarMonth}-01`, { zone: tz });
  const monthStart = monthDt.startOf("month").startOf("week");
  const monthGridDays = Array.from({ length: 42 }, (_, i) =>
    monthStart.plus({ days: i }).toISODate()!
  );

  return (
    <div className="space-y-5">
      {/* Date Header & Calendar Selector */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg sm:text-xl font-semibold font-malayalam">
                {dayInfo.formattedDate} • {language === "ml" ? dayInfo.malayalamDay : dayInfo.englishDay}
              </h1>
              {isToday && (
                <span className="rounded-md bg-teal-700/10 text-teal-700 dark:text-teal-300 px-2 py-0.5 text-[11px] font-semibold">
                  {t.common.today}
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-muted)] font-malayalam mt-0.5">
              {t.diary.promptQuestion}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                handleSelectDate(
                  DateTime.fromISO(selectedDate, { zone: tz }).minus({ days: 1 }).toISODate()!
                )
              }
              className="rounded-lg border border-[var(--border-subtle)] p-1.5 hover:bg-[var(--bg-muted)]"
              aria-label="Previous day"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <input
              type="date"
              max={todayIso}
              value={selectedDate}
              onChange={(e) => handleSelectDate(e.target.value)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1.5 text-xs font-medium"
              aria-label="Select diary date (today or earlier)"
            />

            <button
              type="button"
              disabled={selectedDate >= todayIso}
              onClick={() =>
                handleSelectDate(
                  DateTime.fromISO(selectedDate, { zone: tz }).plus({ days: 1 }).toISODate()!
                )
              }
              className="rounded-lg border border-[var(--border-subtle)] p-1.5 hover:bg-[var(--bg-muted)] disabled:opacity-35 disabled:cursor-not-allowed"
              aria-label="Next day"
            >
              <ChevronRight className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setShowCalendarGrid((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--bg-muted)]"
            >
              <Calendar className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Calendar</span>
            </button>
          </div>
        </div>

        {/* 7-day quick strip (past -> today) */}
        <div className="grid grid-cols-7 gap-1.5">
          {recent7Days.map((iso) => {
            const info = getWeekdayInfo(iso, tz);
            const active = iso === selectedDate;
            return (
              <button
                key={iso}
                type="button"
                onClick={() => handleSelectDate(iso)}
                className={`rounded-lg border py-1.5 px-1 text-center transition-colors ${
                  active
                    ? "border-teal-700 bg-teal-700 text-white"
                    : "border-[var(--border-subtle)] bg-[var(--bg-app)] hover:bg-[var(--bg-muted)]"
                }`}
              >
                <div className="text-[10px] opacity-80">{info.englishDay.slice(0, 3)}</div>
                <div className="text-xs font-semibold">{iso.slice(8)}</div>
              </button>
            );
          })}
        </div>

        {/* Collapsible Month Calendar with Future Dates Strictly Disabled */}
        {showCalendarGrid && (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setCalendarMonth(monthDt.minus({ months: 1 }).toFormat("yyyy-MM"))}
                className="p-1 rounded hover:bg-[var(--bg-muted)]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="text-xs font-semibold">{monthDt.toFormat("MMMM yyyy")}</span>
              <button
                type="button"
                disabled={monthDt.toFormat("yyyy-MM") >= todayIso.slice(0, 7)}
                onClick={() => setCalendarMonth(monthDt.plus({ months: 1 }).toFormat("yyyy-MM"))}
                className="p-1 rounded hover:bg-[var(--bg-muted)] disabled:opacity-30"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-[10px] text-[var(--text-muted)]">
              {["M", "T", "W", "T", "F", "S", "S"].map((d, idx) => (
                <div key={idx}>{d}</div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {monthGridDays.map((iso) => {
                const dt = DateTime.fromISO(iso, { zone: tz });
                const isFuture = iso > todayIso;
                const inMonth = dt.month === monthDt.month;
                const active = iso === selectedDate;
                return (
                  <button
                    key={iso}
                    type="button"
                    disabled={isFuture}
                    onClick={() => {
                      handleSelectDate(iso);
                      setShowCalendarGrid(false);
                    }}
                    title={isFuture ? t.diary.futureDisabledHint : formatDDMMYYYY(iso, tz)}
                    className={`rounded-lg py-1.5 text-xs font-medium transition-colors ${
                      isFuture
                        ? "opacity-25 cursor-not-allowed text-[var(--text-muted)]"
                        : active
                        ? "bg-teal-700 text-white"
                        : inMonth
                        ? "hover:bg-[var(--bg-muted)]"
                        : "opacity-45 hover:bg-[var(--bg-muted)]"
                    }`}
                  >
                    {dt.day}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-[var(--text-muted)] font-malayalam">
              {t.diary.futureDisabledHint}
            </p>
          </div>
        )}

        {/* Daily Summary Strip + Primary Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-[var(--border-subtle)]">
          <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
            <span>
              <strong className="text-[var(--text-main)]">{dailySummary.diaryCount}</strong> diary
            </span>
            <span>•</span>
            <Link href="/tasks" className="hover:underline">
              <strong className="text-[var(--text-main)]">
                {dailySummary.tasksCompleted}/{dailySummary.tasksTotal}
              </strong>{" "}
              tasks
            </Link>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActivePanel(activePanel === "voice" ? "none" : "voice")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                activePanel === "voice"
                  ? "bg-rose-600 text-white"
                  : "bg-teal-700 hover:bg-teal-800 text-white"
              }`}
            >
              <Mic className="h-4 w-4" />
              <span>Voice Record</span>
            </button>

            <button
              type="button"
              onClick={() => setActivePanel(activePanel === "write" ? "none" : "write")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] hover:bg-[var(--bg-muted)] px-3 py-2 text-xs font-semibold"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Diary</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setTaskDueDate(todayIso);
                setActivePanel(activePanel === "task" ? "none" : "task");
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] hover:bg-[var(--bg-muted)] px-3 py-2 text-xs font-semibold"
            >
              <CheckSquare className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
              <span>Add Task</span>
            </button>
          </div>
        </div>
      </div>

      {offlineCached && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs flex items-center gap-2">
          <WifiOff className="h-4 w-4 shrink-0" />
          <span>Offline view: showing cached diary entries saved on this device.</span>
        </div>
      )}

      {statusNotice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between">
          <span>{statusNotice}</span>
          <button type="button" onClick={() => setStatusNotice(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-600 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Voice / Write Diary Panel */}
      {(activePanel === "voice" || activePanel === "write") && (
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-4">
          {activePanel === "voice" && (
            <VoiceRecorder
              aiConfigured={integrations?.ai.configured}
              languageHint={profile?.speech_language || "ml-IN"}
              onTranscriptReady={handleVoiceReady}
            />
          )}

          <form onSubmit={handleSaveManualDiary} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Entry title (optional)"
                className="sm:col-span-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 text-sm font-malayalam"
              />
              <select
                value={entryType}
                onChange={(e) => setEntryType(e.target.value as DiaryEntryType)}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 text-xs font-medium capitalize"
              >
                {DIARY_ENTRY_TYPES.map((et) => (
                  <option key={et} value={et}>
                    Type: {et}
                  </option>
                ))}
              </select>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as DiaryCategory)}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 text-xs font-medium"
              >
                {DIARY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <textarea
              rows={4}
              required
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder='ഉദാ: "ഇന്ന് രാവിലെ 8 മണിക്ക് എഴുന്നേറ്റു. കുറച്ച് സമയം പഠിച്ചു. നാളെ സപ്ലയറെ വിളിക്കണം."'
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3 text-sm font-malayalam focus:outline-none focus:ring-1 focus:ring-teal-600"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-1.5 text-xs cursor-pointer hover:bg-[var(--bg-muted)]">
                <Paperclip className="h-3.5 w-3.5" />
                <span>Attach Photo / PDF</span>
                <input
                  type="file"
                  multiple
                  accept="image/*,application/pdf"
                  className="hidden"
                  onChange={(e) => setPendingFiles(Array.from(e.target.files ?? []))}
                />
              </label>

              {pendingFiles.length > 0 && (
                <span className="text-xs text-[var(--text-muted)]">
                  {pendingFiles.length} file(s) selected
                </span>
              )}

              <div className="flex flex-wrap items-center gap-2 ml-auto">
                {integrations?.ai.configured && (
                  <button
                    type="button"
                    disabled={aiLoading || !content.trim()}
                    onClick={() => void handleAnalyzeWithAI()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-teal-700/40 bg-teal-700/10 text-teal-700 dark:text-teal-300 px-3 py-2 text-xs font-semibold disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {aiLoading ? "Analyzing..." : "Extract Diary + Tasks (AI)"}
                  </button>
                )}

                <button
                  type="submit"
                  disabled={saving || !content.trim()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white px-4 py-2 text-xs font-semibold"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving ? "Saving..." : t.diary.saveEntry}
                </button>
              </div>
            </div>
          </form>

          {/* Editable AI Extraction Review Card (Diary vs Extracted Future Tasks) */}
          {aiPreview && (
            <div className="rounded-xl border border-teal-600/30 bg-[var(--bg-app)] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold text-teal-700 dark:text-teal-300 flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4" />
                  Review Extracted Diary & Tasks Before Saving
                </div>
                <button
                  type="button"
                  onClick={() => setAiPreview(null)}
                  className="text-xs text-[var(--text-muted)] hover:underline"
                >
                  Discard
                </button>
              </div>

              {aiPreview.plan.diaryEntry && (
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3 space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Diary ({formatDDMMYYYY(selectedDate, tz)}) • {aiPreview.plan.diaryEntry.category}
                  </div>
                  <textarea
                    rows={3}
                    value={aiPreview.plan.diaryEntry.content}
                    onChange={(e) =>
                      setAiPreview({
                        ...aiPreview,
                        plan: {
                          ...aiPreview.plan,
                          diaryEntry: {
                            ...aiPreview.plan.diaryEntry!,
                            content: e.target.value,
                          },
                        },
                      })
                    }
                    className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2 text-xs font-malayalam"
                  />
                </div>
              )}

              {aiPreview.plan.tasks.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Extracted Future / Assigned Tasks ({aiPreview.plan.tasks.length})
                  </div>
                  {aiPreview.plan.tasks.map((tk, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] p-2.5 grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs"
                    >
                      <input
                        type="text"
                        value={tk.title}
                        onChange={(e) => {
                          const next = [...aiPreview.plan.tasks];
                          next[idx] = { ...tk, title: e.target.value };
                          setAiPreview({ ...aiPreview, plan: { ...aiPreview.plan, tasks: next } });
                        }}
                        className="sm:col-span-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1 font-malayalam"
                      />
                      <input
                        type="date"
                        value={tk.dueDate || ""}
                        onChange={(e) => {
                          const next = [...aiPreview.plan.tasks];
                          next[idx] = { ...tk, dueDate: e.target.value || null };
                          setAiPreview({ ...aiPreview, plan: { ...aiPreview.plan, tasks: next } });
                        }}
                        className="rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1"
                      />
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          value={tk.assignedToName || ""}
                          placeholder="Assignee"
                          onChange={(e) => {
                            const next = [...aiPreview.plan.tasks];
                            next[idx] = { ...tk, assignedToName: e.target.value || null };
                            setAiPreview({ ...aiPreview, plan: { ...aiPreview.plan, tasks: next } });
                          }}
                          className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const next = aiPreview.plan.tasks.filter((_, i) => i !== idx);
                            setAiPreview({ ...aiPreview, plan: { ...aiPreview.plan, tasks: next } });
                          }}
                          className="p-1 text-rose-600"
                          title="Remove task"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleCommitAIPlan()}
                  className="rounded-lg bg-teal-700 hover:bg-teal-800 text-white px-4 py-2 text-xs font-semibold"
                >
                  {saving ? "Saving..." : "Confirm & Save All"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Quick Add Task Panel */}
      {activePanel === "task" && (
        <form
          onSubmit={handleQuickCreateTask}
          className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">Add Task</span>
            <button type="button" onClick={() => setActivePanel("none")}>
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              required
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="Task title (e.g., നാളെ ബാങ്കിൽ പോകണം)"
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 text-sm font-malayalam"
            />
            <input
              type="text"
              list="diary-contacts-list"
              value={taskAssignee}
              onChange={(e) => setTaskAssignee(e.target.value)}
              placeholder="Assigned person (optional, e.g., Rahul)"
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 text-sm"
            />
            <datalist id="diary-contacts-list">
              {contacts.map((c) => (
                <option key={c.id} value={c.name} />
              ))}
            </datalist>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <input
              type="date"
              value={taskDueDate}
              onChange={(e) => setTaskDueDate(e.target.value)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-2"
            />
            <input
              type="time"
              value={taskDueTime}
              onChange={(e) => setTaskDueTime(e.target.value)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-2"
            />
            <select
              value={taskCategory}
              onChange={(e) => setTaskCategory(e.target.value as TaskCategory)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-2"
            >
              {TASK_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={taskPriority}
              onChange={(e) => setTaskPriority(e.target.value as TaskPriority)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-2 capitalize"
            >
              {TASK_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-teal-700 hover:bg-teal-800 text-white px-4 py-2 text-xs font-semibold"
            >
              {saving ? "Saving..." : "Save Task"}
            </button>
          </div>
        </form>
      )}

      {/* Search & Category Filter */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="h-4 w-4 absolute left-3 top-2.5 text-[var(--text-muted)]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search across diary history..."
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] pl-9 pr-3 py-2 text-xs font-malayalam"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-xs"
        >
          <option value="All">All Categories</option>
          {DIARY_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {/* Diary Entries List */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div key={i} className="h-28 rounded-2xl bg-[var(--bg-muted)] animate-pulse" />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-card)] p-10 text-center space-y-2">
          <p className="text-sm text-[var(--text-muted)] font-malayalam">{t.diary.noEntries}</p>
          <p className="text-xs text-[var(--text-muted)]">
            Use <strong>Voice Record</strong> or <strong>Add Diary</strong> above to log your day.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {entries.map((entry) => {
            const isEditing = editingId === entry.id;
            const vrId = entry.voice_recording_id;
            const hasStoredAudio = Boolean(entry.voice_recording?.storage_path && vrId);
            return (
              <article
                key={entry.id}
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                    <span className="font-semibold text-[var(--text-main)]">
                      {formatDateTimeReadable(entry.recorded_at, tz)}
                    </span>
                    <span className="rounded bg-[var(--bg-muted)] px-2 py-0.5 font-medium capitalize">
                      {entry.entry_type || "diary"}
                    </span>
                    <span className="rounded bg-[var(--bg-muted)] px-2 py-0.5 font-medium">
                      {entry.category}
                    </span>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleSummarize(entry.id)}
                      disabled={summarizingId === entry.id}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:bg-teal-500/10"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {summarizingId === entry.id ? "..." : "Summarize"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(entry.id);
                        setEditTitle(entry.title || "");
                        setEditContent(entry.content);
                        setEditCategory(entry.category);
                      }}
                      className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-muted)]"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteEntry(entry.id)}
                      className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-500/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {isEditing ? (
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      placeholder="Title"
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-1.5 text-sm"
                    />
                    <textarea
                      rows={4}
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2.5 text-sm font-malayalam"
                    />
                    <div className="flex items-center justify-between">
                      <select
                        value={editCategory}
                        onChange={(e) => setEditCategory(e.target.value as DiaryCategory)}
                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1 text-xs"
                      >
                        {DIARY_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="rounded-lg px-3 py-1 text-xs bg-[var(--bg-muted)]"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSaveEdit(entry.id)}
                          className="rounded-lg px-3 py-1 text-xs bg-teal-700 text-white"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    {entry.title && <h2 className="font-semibold text-sm font-malayalam">{entry.title}</h2>}
                    <p className="text-sm font-malayalam whitespace-pre-wrap">{entry.content}</p>

                    {entry.summary && (
                      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3 text-xs font-malayalam">
                        <div className="font-semibold text-teal-700 dark:text-teal-400 mb-0.5">
                          AI Summary
                        </div>
                        <p className="whitespace-pre-wrap">{entry.summary}</p>
                      </div>
                    )}

                    {/* Photo / PDF Attachments */}
                    {entry.attachments && entry.attachments.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {entry.attachments.map((att) =>
                          att.mime_type.startsWith("image/") && att.signed_url ? (
                            <a
                              key={att.id}
                              href={att.signed_url}
                              target="_blank"
                              rel="noreferrer"
                              className="group relative rounded-lg border border-[var(--border-subtle)] overflow-hidden w-24 h-20 block"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={att.signed_url}
                                alt={att.file_name}
                                className="w-full h-full object-cover"
                              />
                              <span className="sr-only">{att.file_name}</span>
                            </a>
                          ) : (
                            <a
                              key={att.id}
                              href={att.signed_url || "#"}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1.5 text-xs"
                            >
                              {att.mime_type.startsWith("image/") ? (
                                <ImageIcon className="h-3.5 w-3.5" />
                              ) : (
                                <FileText className="h-3.5 w-3.5" />
                              )}
                              <span className="truncate max-w-[160px]">{att.file_name}</span>
                            </a>
                          )
                        )}
                      </div>
                    )}

                    {/* Linked Extracted Tasks */}
                    {entry.related_tasks && entry.related_tasks.length > 0 && (
                      <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap gap-1.5">
                        {entry.related_tasks.map((rt) => (
                          <Link
                            key={rt.id}
                            href="/tasks"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1 text-xs hover:border-teal-600"
                          >
                            <CheckSquare className="h-3 w-3 text-teal-600" />
                            <span className="font-malayalam">{rt.title}</span>
                            {rt.due_date && (
                              <span className="text-[10px] text-[var(--text-muted)]">
                                ({formatDDMMYYYY(rt.due_date, tz)})
                              </span>
                            )}
                            {rt.assigned_to_name && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] text-teal-700 dark:text-teal-300">
                                <UserCheck className="h-2.5 w-2.5" />
                                {rt.assigned_to_name}
                              </span>
                            )}
                          </Link>
                        ))}
                      </div>
                    )}

                    {hasStoredAudio && vrId && (
                      <div className="pt-1">
                        {audioUrls[vrId] ? (
                          <audio controls src={audioUrls[vrId]} className="h-8 w-full" />
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handlePlayAudio(vrId)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 text-xs hover:bg-[var(--bg-muted)]"
                          >
                            <Volume2 className="h-3.5 w-3.5 text-teal-600" />
                            Play Voice Recording
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
