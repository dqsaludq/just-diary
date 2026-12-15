"use client";

import React, { useEffect, useRef, useState } from "react";
import { Mic, Pause, Play, Square, Loader2, Volume2, AlertCircle } from "lucide-react";
import { formatDurationMMSS } from "@/lib/datetime";
import { cn } from "@/lib/utils";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export interface VoiceTranscriptionPayload {
  text: string;
  provider: string;
  voiceRecordingId: string | null;
  durationSeconds: number;
  audioObjectUrl?: string;
}

interface VoiceRecorderProps {
  languageHint?: string;
  compact?: boolean;
  aiConfigured?: boolean;
  onTranscriptReady: (payload: VoiceTranscriptionPayload) => void;
  onLiveText?: (liveText: string) => void;
}

export function VoiceRecorder({
  languageHint = "ml-IN",
  compact = false,
  aiConfigured,
  onTranscriptReady,
  onLiveText,
}: VoiceRecorderProps) {
  const [status, setStatus] = useState<"idle" | "recording" | "paused" | "transcribing">("idle");
  const [durationSeconds, setDurationSeconds] = useState(0);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [selectedLang, setSelectedLang] = useState(languageHint);
  const [audioPreviewUrl, setAudioPreviewUrl] = useState<string | null>(null);
  const [hasSpeechRec, setHasSpeechRec] = useState(false);
  const [captureMode, setCaptureMode] = useState<"live" | "audio">("audio");

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const finalSpeechRef = useRef("");
  const liveTranscriptRef = useRef("");
  const durationRef = useRef(0);
  const isActivelyRecordingRef = useRef(false);

  useEffect(() => {
    setSelectedLang(languageHint);
  }, [languageHint]);

  useEffect(() => {
    const supported = Boolean(
      typeof window !== "undefined" &&
        ((window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition ||
          (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition)
    );
    setHasSpeechRec(supported);
    if (supported) {
      setCaptureMode("live");
    }
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore cleanup
      }
      if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
    };
  }, [audioPreviewUrl]);

  const startSpeechPreview = (lang: string) => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionInstance })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionInstance })
        .webkitSpeechRecognition;

    if (!SpeechRec) return;

    try {
      const rec = new SpeechRec();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = lang;
      rec.onresult = (event) => {
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = event.results[i][0]?.transcript || "";
          if (event.results[i].isFinal) {
            finalSpeechRef.current = `${finalSpeechRef.current} ${piece}`.trim();
          } else {
            interim += piece;
          }
        }
        const combined = `${finalSpeechRef.current} ${interim}`.trim();
        liveTranscriptRef.current = combined;
        setLiveTranscript(combined);
        onLiveText?.(combined);
      };
      rec.onerror = () => {
        // Ignore non-fatal browser speech recognition errors; server audio transcription handles full audio
      };
      rec.onend = () => {
        // Android Chrome often ends Web Speech after a short pause even with continuous=true; restart seamlessly while recording
        if (isActivelyRecordingRef.current) {
          try {
            rec.start();
          } catch {
            // ignore restart race
          }
        }
      };
      rec.start();
      recognitionRef.current = rec;
    } catch {
      // Browser speech recognition optional
    }
  };

  const stopSpeechPreview = () => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
  };

  const startRecording = async () => {
    setErrorMessage(null);
    finalSpeechRef.current = "";
    liveTranscriptRef.current = "";
    setLiveTranscript("");
    durationRef.current = 0;
    setDurationSeconds(0);

    // Pure Instant Live Speech mode: zero MediaRecorder mic contention & 0ms wait on stop
    if (captureMode === "live" && hasSpeechRec) {
      isActivelyRecordingRef.current = true;
      setStatus("recording");
      timerRef.current = setInterval(() => {
        durationRef.current += 1;
        setDurationSeconds(durationRef.current);
      }, 1000);
      startSpeechPreview(selectedLang);
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMessage("Your browser does not support microphone audio capture.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          channelCount: 1,
        },
      });
      streamRef.current = stream;

      const preferredTypes = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
        "audio/ogg;codecs=opus",
      ];
      const supportedMime =
        preferredTypes.find((m) => MediaRecorder.isTypeSupported(m)) || "";

      let recorder: MediaRecorder;
      try {
        recorder = supportedMime
          ? new MediaRecorder(stream, { mimeType: supportedMime, audioBitsPerSecond: 24000 })
          : new MediaRecorder(stream, { audioBitsPerSecond: 24000 });
      } catch {
        recorder = supportedMime
          ? new MediaRecorder(stream, { mimeType: supportedMime })
          : new MediaRecorder(stream);
      }

      chunksRef.current = [];
      isActivelyRecordingRef.current = true;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        isActivelyRecordingRef.current = false;
        stopSpeechPreview();
        if (timerRef.current) clearInterval(timerRef.current);
        stream.getTracks().forEach((t) => t.stop());

        const mime = recorder.mimeType || supportedMime || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: mime });
        const previewUrl = URL.createObjectURL(blob);
        setAudioPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return previewUrl;
        });

        await uploadAndTranscribe(blob, mime, durationRef.current, previewUrl);
      };

      // Use 1-second timeslice + 24kbps speech bitrate for fast mobile uploads
      recorder.start(1000);
      mediaRecorderRef.current = recorder;
      setStatus("recording");

      timerRef.current = setInterval(() => {
        durationRef.current += 1;
        setDurationSeconds(durationRef.current);
      }, 1000);

      startSpeechPreview(selectedLang);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? `Microphone access failed: ${err.message}`
          : "Microphone permission denied. Please enable microphone access."
      );
      setStatus("idle");
    }
  };

  const pauseRecording = () => {
    if (captureMode === "live" && !mediaRecorderRef.current) {
      isActivelyRecordingRef.current = false;
      stopSpeechPreview();
      if (timerRef.current) clearInterval(timerRef.current);
      setStatus("paused");
      return;
    }
    const rec = mediaRecorderRef.current;
    if (rec && rec.state === "recording") {
      isActivelyRecordingRef.current = false;
      rec.pause();
      stopSpeechPreview();
      if (timerRef.current) clearInterval(timerRef.current);
      setStatus("paused");
    }
  };

  const resumeRecording = () => {
    if (captureMode === "live" && !mediaRecorderRef.current) {
      isActivelyRecordingRef.current = true;
      timerRef.current = setInterval(() => {
        durationRef.current += 1;
        setDurationSeconds(durationRef.current);
      }, 1000);
      startSpeechPreview(selectedLang);
      setStatus("recording");
      return;
    }
    const rec = mediaRecorderRef.current;
    if (rec && rec.state === "paused") {
      isActivelyRecordingRef.current = true;
      rec.resume();
      timerRef.current = setInterval(() => {
        durationRef.current += 1;
        setDurationSeconds(durationRef.current);
      }, 1000);
      startSpeechPreview(selectedLang);
      setStatus("recording");
    }
  };

  const stopRecording = () => {
    const rec = mediaRecorderRef.current;
    if (!rec && (status === "recording" || status === "paused")) {
      isActivelyRecordingRef.current = false;
      stopSpeechPreview();
      if (timerRef.current) clearInterval(timerRef.current);
      const captured = (finalSpeechRef.current || liveTranscriptRef.current).trim();
      setStatus("idle");
      if (captured) {
        onTranscriptReady({
          text: captured,
          provider: "browser",
          voiceRecordingId: null,
          durationSeconds: durationRef.current,
        });
      } else {
        setErrorMessage("No speech detected. Speak clearly after tapping the mic button.");
      }
      return;
    }

    if (rec && (rec.state === "recording" || rec.state === "paused")) {
      isActivelyRecordingRef.current = false;
      const immediateBrowserText = (finalSpeechRef.current || liveTranscriptRef.current).trim();
      setStatus(immediateBrowserText ? "idle" : "transcribing");
      rec.stop();
      mediaRecorderRef.current = null;
    }
  };

  const uploadAndTranscribe = async (
    blob: Blob,
    mimeType: string,
    durationSec: number,
    previewUrl: string
  ) => {
    const browserText = (finalSpeechRef.current || liveTranscriptRef.current).trim();

    if (blob.size === 0 && !browserText) {
      setStatus("idle");
      setErrorMessage("Recording was too short or silent. Tap mic and speak for at least 1 second.");
      return;
    }

    const blobToBase64 = (targetBlob: Blob): Promise<string> =>
      new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const resStr = typeof reader.result === "string" ? reader.result : "";
          const commaIdx = resStr.indexOf(",");
          resolve(commaIdx >= 0 ? resStr.slice(commaIdx + 1) : resStr);
        };
        reader.onerror = () => reject(new Error("Could not read audio recording."));
        reader.readAsDataURL(targetBlob);
      });

    const buildRequestInit = async (signal?: AbortSignal): Promise<RequestInit> => {
      // Send reliable JSON base64 for clips <= 3 MB so Android Chrome avoids multipart FormData blob drops
      if (blob.size <= 3 * 1024 * 1024) {
        const audioBase64 = await blobToBase64(blob);
        return {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            audioBase64,
            mimeType: mimeType || blob.type || "audio/webm",
            durationSeconds: durationSec,
            languageHint: selectedLang,
            browserTranscript: browserText,
          }),
          signal,
        };
      }
      const formData = new FormData();
      formData.append("audio", blob, `voice-${Date.now()}.webm`);
      formData.append("durationSeconds", String(durationSec));
      formData.append("languageHint", selectedLang);
      if (browserText) {
        formData.append("browserTranscript", browserText);
      }
      return { method: "POST", body: formData, signal };
    };

    // Instant path (< 50ms): when browser Web Speech already captured speech, deliver text right away and archive audio in background
    if (browserText) {
      setStatus("idle");
      onTranscriptReady({
        text: browserText,
        provider: "browser",
        voiceRecordingId: null,
        durationSeconds: durationSec,
        audioObjectUrl: previewUrl,
      });
      void buildRequestInit()
        .then((init) => fetch("/api/ai/transcribe?saveOnly=1", init))
        .catch(() => undefined);
      return;
    }

    const sendWithSingleRetry = async (signal: AbortSignal) => {
      const init = await buildRequestInit(signal);
      try {
        return await fetch("/api/ai/transcribe", init);
      } catch (firstErr) {
        if (firstErr instanceof Error && firstErr.name === "AbortError") throw firstErr;
        return await fetch("/api/ai/transcribe", await buildRequestInit(signal));
      }
    };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25_000);

    try {
      const res = await sendWithSingleRetry(controller.signal);

      const json = await res.json();

      if (res.ok && json.text) {
        setStatus("idle");
        onTranscriptReady({
          text: json.text,
          provider: json.provider || "ai",
          voiceRecordingId: json.voiceRecordingId ?? null,
          durationSeconds: durationSec,
          audioObjectUrl: previewUrl,
        });
        return;
      }

      // If AI server transcription is not configured or free quota is exhausted, report clearly
      if (
        (res.status === 503 && json.code === "AI_NOT_CONFIGURED") ||
        res.status === 429 ||
        json.code === "AI_QUOTA_EXHAUSTED"
      ) {
        const isQuota = res.status === 429 || json.code === "AI_QUOTA_EXHAUSTED";
        setStatus("idle");
        setErrorMessage(
          isQuota
            ? "Free Gemini AI quota is exhausted right now. Switch to ⚡ Instant mode or type manually."
            : "Server AI key (GEMINI_API_KEY) is not set yet. Use ⚡ Instant mode above for free live voice typing!"
        );
        if (hasSpeechRec) {
          setCaptureMode("live");
        }
        return;
      }

      setStatus("idle");
      setErrorMessage(json.error || "Transcription failed.");
    } catch (err) {
      setStatus("idle");
      if (err instanceof Error && err.name === "AbortError") {
        setErrorMessage("Upload timed out. Switched to ⚡ Instant mode — tap mic to speak directly.");
      } else {
        setErrorMessage(
          hasSpeechRec
            ? "Mobile network upload failed — switched to ⚡ Instant mode. Tap mic to speak directly!"
            : err instanceof Error
            ? err.message
            : "Network error while uploading audio."
        );
      }
      if (hasSpeechRec) {
        setCaptureMode("live");
      }
    } finally {
      clearTimeout(timeoutId);
    }
  };

  return (
    <div
      className={cn(
        "rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 shadow-sm",
        compact && "p-3.5"
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "inline-flex h-2.5 w-2.5 rounded-full",
              status === "recording"
                ? "bg-rose-500 animate-pulse"
                : status === "paused"
                ? "bg-amber-500"
                : status === "transcribing"
                ? "bg-teal-500 animate-pulse"
                : "bg-slate-400"
            )}
          />
          <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            {status === "recording"
              ? "Recording • മലയാളം / English"
              : status === "paused"
              ? "Paused"
              : status === "transcribing"
              ? "Transcribing audio..."
              : "Ready to record"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {hasSpeechRec && (
            <button
              type="button"
              disabled={status !== "idle"}
              onClick={() => setCaptureMode((m) => (m === "live" ? "audio" : "live"))}
              title={
                captureMode === "live"
                  ? "Instant zero-delay browser speech-to-text"
                  : aiConfigured
                  ? "Record audio + transcribe via Gemini AI"
                  : "Record audio (add GEMINI_API_KEY in Settings/Vercel)"
              }
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1 text-[11px] font-medium text-[var(--text-main)] disabled:opacity-50"
            >
              {captureMode === "live" ? "⚡ Instant" : "🎙 Audio"}
            </button>
          )}
          <select
            aria-label="Speech recognition language"
            value={selectedLang}
            disabled={status !== "idle"}
            onChange={(e) => setSelectedLang(e.target.value)}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1 text-xs font-medium text-[var(--text-main)]"
          >
            <option value="ml-IN">മലയാളം (ml-IN)</option>
            <option value="en-IN">English / Mixed (en-IN)</option>
          </select>
          <span className="font-mono text-sm font-semibold tabular-nums text-[var(--text-main)]">
            {formatDurationMMSS(durationSeconds)}
          </span>
        </div>
      </div>

      <div className="flex flex-col items-center justify-center py-3 gap-4">
        <div className="relative flex items-center justify-center">
          {status === "recording" && (
            <span className="mic-pulse-ring absolute inset-0 rounded-full bg-rose-500/35" />
          )}
          <button
            type="button"
            disabled={status === "transcribing"}
            onClick={status === "idle" ? startRecording : stopRecording}
            aria-label={status === "idle" ? "Start Malayalam voice recording" : "Stop recording"}
            className={cn(
              "relative z-10 flex items-center justify-center rounded-full text-white shadow-lg transition-all active:scale-95 focus:outline-none focus:ring-4",
              compact ? "h-16 w-16" : "h-20 w-20",
              status === "idle" &&
                "bg-teal-700 hover:bg-teal-800 focus:ring-teal-500/30 dark:bg-teal-600 dark:hover:bg-teal-500",
              (status === "recording" || status === "paused") &&
                "bg-rose-600 hover:bg-rose-700 focus:ring-rose-500/30",
              status === "transcribing" && "bg-slate-600 cursor-not-allowed"
            )}
          >
            {status === "transcribing" ? (
              <Loader2 className="h-8 w-8 animate-spin" />
            ) : status === "idle" ? (
              <Mic className={compact ? "h-7 w-7" : "h-9 w-9"} />
            ) : (
              <Square className="h-7 w-7 fill-current" />
            )}
          </button>
        </div>

        {(status === "recording" || status === "paused") && (
          <div className="flex items-center gap-3">
            {status === "recording" ? (
              <button
                type="button"
                onClick={pauseRecording}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-4 py-2 text-sm font-medium hover:opacity-90"
              >
                <Pause className="h-4 w-4" /> Pause
              </button>
            ) : (
              <button
                type="button"
                onClick={resumeRecording}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                <Play className="h-4 w-4" /> Resume
              </button>
            )}
            <button
              type="button"
              onClick={stopRecording}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700"
            >
              <Square className="h-4 w-4 fill-current" /> Stop & Transcribe
            </button>
          </div>
        )}

        {status === "idle" && (
          <p className="text-center text-xs text-[var(--text-muted)] font-malayalam">
            മൈക്ക് ബട്ടൺ അമർത്തി മലയാളത്തിലോ ഇംഗ്ലീഷിലോ സംസാരിക്കുക (Tap to record)
          </p>
        )}
      </div>

      {liveTranscript && (
        <div className="mt-2 rounded-xl bg-[var(--bg-muted)] p-3 text-sm font-malayalam text-[var(--text-main)]">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
            Live Preview
          </div>
          {liveTranscript}
        </div>
      )}

      {audioPreviewUrl && status === "idle" && (
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] p-2.5">
          <Volume2 className="h-4 w-4 shrink-0 text-teal-600" />
          <audio controls src={audioPreviewUrl} className="h-8 w-full" />
        </div>
      )}

      {errorMessage && (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}
    </div>
  );
}
