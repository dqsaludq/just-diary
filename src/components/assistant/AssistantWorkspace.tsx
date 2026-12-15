"use client";

import React, { useEffect, useState } from "react";
import {
  Sparkles,
  Send,
  Calendar,
  CheckSquare,
  BookOpen,
  Flame,
  Bell,
  CheckCircle2,
  AlertCircle,
  Mic,
} from "lucide-react";
import { useApp } from "@/components/providers/AppProvider";
import { VoiceRecorder, type VoiceTranscriptionPayload } from "@/components/voice/VoiceRecorder";
import type { AIActionPlan } from "@/lib/ai/plan-schema";
import { formatDDMMYYYY } from "@/lib/datetime";
import type { AIConversationMessage } from "@/types/database";

const SAMPLE_PROMPTS = [
  "ഇന്ന് എനിക്ക് എന്തൊക്കെയാണ് ചെയ്യാനുള്ളത്?",
  "നാളെ എത്ര മണിക്ക് മീറ്റിംഗ് ഉണ്ട്?",
  "ഈ ആഴ്ചയിലെ പെൻഡിംഗ് ടാസ്കുകൾ ഏതൊക്കെയാണ്?",
  "കഴിഞ്ഞ മാസം ഞാൻ എന്തൊക്കെയാണ് പ്ലാൻ ചെയ്തത്?",
  "ഇന്ന് ഡയറിയിൽ എന്താണ് എഴുതിയത്?",
  "ഇന്ന് രാവിലെ 8 മണിക്ക് എഴുന്നേറ്റു. കുറച്ച് സമയം പഠിച്ചു. നാളെ സപ്ലയറെ വിളിക്കണം.",
];

export function AssistantWorkspace() {
  const { profile, refreshAppState } = useApp();
  const [sessionId] = useState(() => crypto.randomUUID());
  const [messages, setMessages] = useState<AIConversationMessage[]>([]);
  const [input, setInput] = useState("");
  const [voiceRecordingId, setVoiceRecordingId] = useState<string | null>(null);
  const [inputMode, setInputMode] = useState<"text" | "voice">("text");
  const [showMic, setShowMic] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingPlan, setPendingPlan] = useState<{
    plan: AIActionPlan;
    rawText: string;
    inputMode: "text" | "voice";
    voiceRecordingId: string | null;
  } | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/ai/history");
      if (res.ok) {
        const json = await res.json();
        setMessages((json.messages ?? []).slice(-30));
      }
    })();
  }, []);

  const handleSend = async (overrideText?: string) => {
    const textToSend = (overrideText ?? input).trim();
    if (!textToSend || loading) return;

    setLoading(true);
    setError(null);
    setPendingPlan(null);

    const optimisticUser: AIConversationMessage = {
      id: `temp-${Date.now()}`,
      user_id: "",
      session_id: sessionId,
      role: "user",
      content: textToSend,
      input_mode: inputMode,
      detected_intent: null,
      structured_output: null,
      created_records: [],
      voice_recording_id: voiceRecordingId,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUser]);
    if (!overrideText) setInput("");

    try {
      const res = await fetch("/api/ai/process", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: textToSend,
          input_mode: inputMode,
          session_id: sessionId,
          voice_recording_id: voiceRecordingId,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "AI assistant error");
      } else {
        const plan = json.plan as AIActionPlan;
        const assistantMsg: AIConversationMessage = {
          id: `ast-${Date.now()}`,
          user_id: "",
          session_id: sessionId,
          role: "assistant",
          content: plan.clarificationQuestion || plan.reply,
          input_mode: "text",
          detected_intent: plan.primaryIntent,
          structured_output: plan as unknown as Record<string, unknown>,
          created_records: json.createdRecords ?? [],
          voice_recording_id: null,
          created_at: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, assistantMsg]);

        const hasItems =
          Boolean(plan.diaryEntry) ||
          plan.events.length > 0 ||
          plan.tasks.length > 0 ||
          plan.habits.length > 0 ||
          plan.reminders.length > 0 ||
          plan.taskUpdates.length > 0;

        if (!json.committed && hasItems && !plan.needsClarification) {
          setPendingPlan({
            plan,
            rawText: textToSend,
            inputMode,
            voiceRecordingId,
          });
        }
        if (json.committed) {
          void refreshAppState();
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
      setVoiceRecordingId(null);
      setInputMode("text");
    }
  };

  const handleConfirmPlan = async () => {
    if (!pendingPlan) return;
    setLoading(true);
    try {
      const res = await fetch("/api/ai/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(pendingPlan),
      });
      const json = await res.json();
      if (res.ok) {
        setPendingPlan(null);
        setMessages((prev) => [
          ...prev,
          {
            id: `confirm-${Date.now()}`,
            user_id: "",
            session_id: sessionId,
            role: "assistant",
            content: "Confirmed and saved to your schedule.",
            input_mode: "text",
            detected_intent: "committed",
            structured_output: null,
            created_records: json.createdRecords ?? [],
            voice_recording_id: null,
            created_at: new Date().toISOString(),
          },
        ]);
        void refreshAppState();
      } else {
        setError(json.error || "Could not commit plan");
      }
    } finally {
      setLoading(false);
    }
  };

  const onVoiceReady = (payload: VoiceTranscriptionPayload) => {
    setInput(payload.text);
    setVoiceRecordingId(payload.voiceRecordingId);
    setInputMode("voice");
    setShowMic(false);
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold font-malayalam flex items-center gap-2">
          <Sparkles className="h-6 w-6 text-teal-600" />
          Just Diary AI
        </h1>
        <p className="text-sm text-[var(--text-muted)] font-malayalam mt-1">
          Speak or type naturally in Malayalam or English
        </p>
      </div>

      {/* Example Malayalam & Memory Prompts */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
        <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2.5">
          Example Prompts
        </div>
        <div className="flex flex-wrap gap-2">
          {SAMPLE_PROMPTS.map((sample, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setInput(sample)}
              className="text-left rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] hover:border-teal-600 px-3 py-1.5 text-xs font-malayalam transition-colors"
            >
              {sample}
            </button>
          ))}
        </div>
      </div>

      {/* Conversation Feed */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 min-h-[340px] max-h-[55vh] overflow-y-auto space-y-4">
        {messages.length === 0 ? (
          <div className="h-64 flex flex-col items-center justify-center text-center text-[var(--text-muted)]">
            <Sparkles className="h-10 w-10 text-teal-600/50 mb-3" />
            <p className="text-sm font-malayalam max-w-md">
              മലയാളത്തിൽ നിങ്ങളുടെ മീറ്റിംഗുകൾ, ടാസ്കുകൾ, അല്ലെങ്കിൽ ഡയറി കുറിപ്പുകൾ പങ്കിടുക. Just Diary എല്ലാം കൃത്യമായി ക്രമീകരിക്കും.
            </p>
          </div>
        ) : (
          messages.map((m) => {
            const isUser = m.role === "user";
            const plan = m.structured_output as AIActionPlan | null;
            return (
              <div
                key={m.id}
                className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
              >
                <div
                  className={`max-w-[90%] sm:max-w-[80%] rounded-2xl px-4 py-3 text-sm font-malayalam ${
                    isUser
                      ? "bg-teal-700 text-white"
                      : "bg-[var(--bg-muted)] text-[var(--text-main)]"
                  }`}
                >
                  <p className="whitespace-pre-wrap">{m.content}</p>

                  {!isUser && m.created_records && m.created_records.length > 0 && (
                    <div className="mt-3 pt-2.5 border-t border-[var(--border-subtle)] flex flex-wrap gap-1.5">
                      {m.created_records.map((rec, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 text-[11px] font-medium"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          {rec.type}: {rec.title}
                        </span>
                      ))}
                    </div>
                  )}

                  {!isUser && plan && !m.created_records?.length && (
                    <div className="mt-2 space-y-1.5 text-xs">
                      {plan.events?.map((ev, idx) => (
                        <div key={idx} className="flex items-center gap-1.5 text-teal-700 dark:text-teal-300">
                          <Calendar className="h-3.5 w-3.5" />
                          <span>
                            {ev.title} ({ev.date ? formatDDMMYYYY(ev.date) : "No date"}{" "}
                            {ev.startTime || (ev.isAllDay ? "All day" : "Time pending")})
                          </span>
                        </div>
                      ))}
                      {plan.tasks?.map((tk, idx) => (
                        <div key={idx} className="flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
                          <CheckSquare className="h-3.5 w-3.5" />
                          <span>
                            {tk.title} {tk.dueDate ? `(${formatDDMMYYYY(tk.dueDate)})` : ""}
                          </span>
                        </div>
                      ))}
                      {plan.habits?.map((hb, idx) => (
                        <div key={idx} className="flex items-center gap-1.5 text-orange-600 dark:text-orange-300">
                          <Flame className="h-3.5 w-3.5" />
                          <span>
                            {hb.title} ({hb.frequency})
                          </span>
                        </div>
                      ))}
                      {plan.reminders?.map((rm, idx) => (
                        <div key={idx} className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-300">
                          <Bell className="h-3.5 w-3.5" />
                          <span>
                            {rm.title} ({formatDDMMYYYY(rm.date)} {rm.time})
                          </span>
                        </div>
                      ))}
                      {plan.diaryEntry && (
                        <div className="flex items-center gap-1.5 text-sky-700 dark:text-sky-300">
                          <BookOpen className="h-3.5 w-3.5" />
                          <span>Diary: {plan.diaryEntry.category}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {pendingPlan && (
        <div className="rounded-2xl border border-teal-500/40 bg-teal-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm font-malayalam">
            <strong>Confirm before saving:</strong> Ready to save recognized items into your schedule.
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPendingPlan(null)}
              className="rounded-xl border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-medium"
            >
              Discard
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={handleConfirmPlan}
              className="rounded-xl bg-teal-700 hover:bg-teal-800 text-white px-4 py-1.5 text-xs font-semibold"
            >
              Confirm &amp; Save
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-400 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {showMic && (
        <VoiceRecorder
          compact
          languageHint={profile?.speech_language || "ml-IN"}
          onTranscriptReady={onVoiceReady}
        />
      )}

      {/* Input Bar */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-2.5 flex items-end gap-2 shadow-sm">
        <button
          type="button"
          onClick={() => setShowMic((v) => !v)}
          aria-label="Toggle voice input"
          className={`h-11 w-11 shrink-0 rounded-xl flex items-center justify-center transition-colors ${
            showMic
              ? "bg-rose-600 text-white"
              : "bg-[var(--bg-muted)] hover:bg-teal-700 hover:text-white text-[var(--text-main)]"
          }`}
        >
          <Mic className="h-5 w-5" />
        </button>

        <textarea
          rows={2}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void handleSend();
            }
          }}
          placeholder="മലയാളത്തിലോ ഇംഗ്ലീഷിലോ ചോദിക്കുക അല്ലെങ്കിൽ പറയുക..."
          className="flex-1 resize-none bg-transparent py-2 px-2 text-sm font-malayalam focus:outline-none"
        />

        <button
          type="button"
          disabled={loading || !input.trim()}
          onClick={() => void handleSend()}
          className="h-11 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white font-semibold text-sm inline-flex items-center gap-2 shrink-0"
        >
          <Send className="h-4 w-4" />
          <span className="hidden sm:inline">Send</span>
        </button>
      </div>
    </div>
  );
}
