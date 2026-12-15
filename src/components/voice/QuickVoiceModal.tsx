"use client";

import React, { useState } from "react";
import { X, Sparkles, Send, CheckCircle2, Calendar, CheckSquare, BookOpen, Flame, Bell } from "lucide-react";
import { useApp } from "@/components/providers/AppProvider";
import { VoiceRecorder, type VoiceTranscriptionPayload } from "@/components/voice/VoiceRecorder";
import type { AIActionPlan } from "@/lib/ai/plan-schema";
import { formatDDMMYYYY, todayIsoDate } from "@/lib/datetime";

interface ProcessResponse {
  sessionId: string;
  plan: AIActionPlan;
  committed: boolean;
  createdRecords: Array<{ type: string; id: string; title: string }>;
}

export function QuickVoiceModal() {
  const { quickVoiceOpen, setQuickVoiceOpen, profile, integrations, refreshAppState } = useApp();
  const [text, setText] = useState("");
  const [voiceRecordingId, setVoiceRecordingId] = useState<string | null>(null);
  const [inputMode, setInputMode] = useState<"text" | "voice">("voice");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ProcessResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!quickVoiceOpen) return null;

  const handleTranscript = (payload: VoiceTranscriptionPayload) => {
    setText(payload.text);
    setVoiceRecordingId(payload.voiceRecordingId);
    setInputMode("voice");
  };

  const handleProcess = async (forceCommit?: boolean) => {
    if (!text.trim()) return;
    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/ai/process", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: text.trim(),
          input_mode: inputMode,
          voice_recording_id: voiceRecordingId,
          commit: forceCommit,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (res.status === 429 || json.quotaExhausted || json.code === "AI_QUOTA_EXHAUSTED") {
          setError(
            "Free Gemini AI quota is exhausted right now. Add your entry manually in Diary or Tasks instead."
          );
        } else {
          setError(json.error || "AI processing failed");
        }
      } else {
        setResult(json);
        if (json.committed) {
          void refreshAppState();
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmPendingPlan = async () => {
    if (!result?.plan) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/ai/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plan: result.plan,
          rawText: text,
          inputMode,
          voiceRecordingId,
        }),
      });
      const json = await res.json();
      if (res.ok) {
        setResult({ ...result, committed: true, createdRecords: json.createdRecords });
        void refreshAppState();
      } else {
        setError(json.error || "Failed to save plan");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleDirectSaveDiary = async () => {
    if (!text.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/diary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: text.trim(),
          original_transcript: voiceRecordingId ? text.trim() : null,
          category: "Personal",
          entry_type: "diary",
          entry_date: todayIsoDate(profile?.timezone || "Asia/Kolkata"),
          language: profile?.primary_language || "ml",
          voice_recording_id: voiceRecordingId,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Failed to save diary entry.");
      } else {
        setResult({
          sessionId: "manual",
          committed: true,
          createdRecords: [{ type: "diary", id: json.entry?.id || "saved", title: text.trim().slice(0, 40) }],
          plan: {
            primaryIntent: "diary_entry",
            confidence: 1,
            needsClarification: false,
            clarificationQuestion: null,
            reply: "Saved directly to today's Diary.",
            diaryEntry: null,
            events: [],
            tasks: [],
            habits: [],
            reminders: [],
            taskUpdates: [],
          },
        });
        void refreshAppState();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  };

  const closeAndReset = () => {
    setQuickVoiceOpen(false);
    setText("");
    setResult(null);
    setError(null);
    setVoiceRecordingId(null);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4">
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-2xl max-h-[90vh] overflow-y-auto p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-teal-600" />
            <h2 className="font-bold text-base font-malayalam">Just Diary — Voice Entry</h2>
          </div>
          <button
            type="button"
            onClick={closeAndReset}
            className="rounded-full p-2 hover:bg-[var(--bg-muted)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <VoiceRecorder
          compact
          aiConfigured={integrations?.ai.configured}
          languageHint={profile?.speech_language || "ml-IN"}
          onLiveText={(live) => setText(live)}
          onTranscriptReady={handleTranscript}
        />

        <div>
          <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1">
            Editable Transcript / Malayalam or English Command
          </label>
          <textarea
            rows={3}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (!voiceRecordingId) setInputMode("text");
            }}
            placeholder='ഉദാ: "ഇന്ന് ബാങ്കിൽ പോയി. നാളെ സപ്ലയറെ വിളിക്കണം."'
            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3 text-sm font-malayalam focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={loading || !text.trim()}
            onClick={() => void handleDirectSaveDiary()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] hover:bg-[var(--bg-muted)] disabled:opacity-50 py-2.5 px-3.5 text-sm font-semibold"
          >
            <BookOpen className="h-4 w-4 text-teal-700" />
            Save Diary
          </button>
          <button
            type="button"
            disabled={loading || !text.trim()}
            onClick={() => handleProcess()}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white py-2.5 px-4 text-sm font-semibold"
          >
            <Send className="h-4 w-4" />
            {loading ? "Processing..." : "Analyze & Organize"}
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-400">
            {error}
          </div>
        )}

        {result && (
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-app)] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                Intent: {result.plan.primaryIntent}
              </span>
              {result.committed && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Saved
                </span>
              )}
            </div>

            <p className="text-sm font-malayalam">{result.plan.clarificationQuestion || result.plan.reply}</p>

            {/* Structured preview items */}
            <div className="space-y-2 text-xs">
              {result.plan.events.map((ev, idx) => (
                <div key={idx} className="flex items-center gap-2 rounded-lg bg-[var(--bg-card)] p-2 border border-[var(--border-subtle)]">
                  <Calendar className="h-4 w-4 text-teal-600 shrink-0" />
                  <span>
                    <strong>{ev.title}</strong> — {ev.date ? formatDDMMYYYY(ev.date) : "Date?"}{" "}
                    {ev.isAllDay ? "(All Day)" : ev.startTime || "(Time needed)"}
                  </span>
                </div>
              ))}
              {result.plan.tasks.map((tk, idx) => (
                <div key={idx} className="flex items-center gap-2 rounded-lg bg-[var(--bg-card)] p-2 border border-[var(--border-subtle)]">
                  <CheckSquare className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>
                    <strong>{tk.title}</strong> {tk.dueDate ? `(${formatDDMMYYYY(tk.dueDate)})` : ""}{" "}
                    {tk.isPreparationTask ? "• Prep Task" : ""}
                  </span>
                </div>
              ))}
              {result.plan.habits.map((hb, idx) => (
                <div key={idx} className="flex items-center gap-2 rounded-lg bg-[var(--bg-card)] p-2 border border-[var(--border-subtle)]">
                  <Flame className="h-4 w-4 text-orange-500 shrink-0" />
                  <span>
                    <strong>{hb.title}</strong> ({hb.frequency})
                  </span>
                </div>
              ))}
              {result.plan.reminders.map((rm, idx) => (
                <div key={idx} className="flex items-center gap-2 rounded-lg bg-[var(--bg-card)] p-2 border border-[var(--border-subtle)]">
                  <Bell className="h-4 w-4 text-indigo-500 shrink-0" />
                  <span>
                    <strong>{rm.title}</strong> — {formatDDMMYYYY(rm.date)} {rm.time}
                  </span>
                </div>
              ))}
              {result.plan.diaryEntry && (
                <div className="flex items-center gap-2 rounded-lg bg-[var(--bg-card)] p-2 border border-[var(--border-subtle)]">
                  <BookOpen className="h-4 w-4 text-sky-600 shrink-0" />
                  <span>
                    Diary ({result.plan.diaryEntry.category}): {result.plan.diaryEntry.content.slice(0, 80)}
                  </span>
                </div>
              )}
            </div>

            {!result.committed && !result.plan.needsClarification && (
              <button
                type="button"
                disabled={loading}
                onClick={handleConfirmPendingPlan}
                className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-2 text-xs font-semibold"
              >
                Confirm &amp; Save
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
