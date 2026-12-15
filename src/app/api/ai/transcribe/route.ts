import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/supabase/server";
import { getServerEnv } from "@/lib/env";
import { checkRateLimit } from "@/lib/security/rate-limit";
import {
  AINotConfiguredError,
  AIQuotaExhaustedError,
  transcribeAudioWithAI,
} from "@/lib/ai/providers";

export const maxDuration = 60;

const MAX_AUDIO_BYTES = 50 * 1024 * 1024;

interface ExtractedAudioInput {
  audioBuffer: Buffer;
  fileSize: number;
  cleanMime: string;
  durationSeconds: number;
  languageHint: string;
  browserTranscript: string;
}

async function parseAudioRequest(request: NextRequest): Promise<ExtractedAudioInput | { error: string }> {
  const contentType = request.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const body = (await request.json().catch(() => null)) as {
      audioBase64?: unknown;
      mimeType?: unknown;
      durationSeconds?: unknown;
      languageHint?: unknown;
      browserTranscript?: unknown;
    } | null;

    if (!body || typeof body.audioBase64 !== "string" || !body.audioBase64.length) {
      return { error: "Missing audio payload." };
    }
    const audioBuffer = Buffer.from(body.audioBase64, "base64");
    if (audioBuffer.byteLength === 0 || audioBuffer.byteLength > MAX_AUDIO_BYTES) {
      return { error: "Audio file must be between 1 byte and 50 MB." };
    }
    const rawMime = typeof body.mimeType === "string" ? body.mimeType : "audio/webm";
    return {
      audioBuffer,
      fileSize: audioBuffer.byteLength,
      cleanMime: rawMime.split(";")[0] || "audio/webm",
      durationSeconds: Math.max(0, Math.round(Number(body.durationSeconds || 0))),
      languageHint: String(body.languageHint || "ml-IN"),
      browserTranscript: String(body.browserTranscript || "").trim(),
    };
  }

  const formData = await request.formData().catch(() => null);
  if (!formData) {
    return { error: "Invalid audio request payload." };
  }
  const file = formData.get("audio");
  if (!(file instanceof File)) {
    return { error: "Missing 'audio' file field." };
  }
  if (file.size === 0 || file.size > MAX_AUDIO_BYTES) {
    return { error: "Audio file must be between 1 byte and 50 MB." };
  }
  const arrayBuffer = await file.arrayBuffer();
  return {
    audioBuffer: Buffer.from(arrayBuffer),
    fileSize: file.size,
    cleanMime: (file.type || "audio/webm").split(";")[0] || "audio/webm",
    durationSeconds: Math.max(0, Math.round(Number(formData.get("durationSeconds") || 0))),
    languageHint: String(formData.get("languageHint") || "ml-IN"),
    browserTranscript: String(formData.get("browserTranscript") || "").trim(),
  };
}

export async function POST(request: NextRequest) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const rl = checkRateLimit(`transcribe:${ctx.user.id}`, 20, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Please wait before transcribing again." },
      { status: 429, headers: { "Retry-After": String(rl.resetAfterSeconds) } }
    );
  }

  const parsedInput = await parseAudioRequest(request);
  if ("error" in parsedInput) {
    return NextResponse.json({ error: parsedInput.error }, { status: 400 });
  }

  const { audioBuffer, fileSize, cleanMime, durationSeconds, languageHint, browserTranscript } =
    parsedInput;
  const saveOnly = request.nextUrl.searchParams.get("saveOnly") === "1";

  // Fast-fail immediately if Gemini is not configured and we don't even have a browser transcript
  const env = getServerEnv();
  if (!saveOnly && !browserTranscript && !env.geminiApiKey) {
    const missing = new AINotConfiguredError();
    return NextResponse.json(
      {
        error: missing.message,
        code: missing.code,
        configured: false,
        quotaExhausted: false,
        voiceRecordingId: null,
        storagePath: null,
        browserTranscript: null,
      },
      { status: 503 }
    );
  }

  const { data: profile } = await ctx.supabase
    .from("profiles")
    .select("save_original_audio")
    .eq("id", ctx.user.id)
    .maybeSingle();

  const shouldSaveAudio = profile?.save_original_audio ?? true;
  const ext = cleanMime.includes("mp4") || cleanMime.includes("m4a")
    ? "m4a"
    : cleanMime.includes("ogg")
    ? "ogg"
    : cleanMime.includes("wav")
    ? "wav"
    : "webm";

  const uploadAudioIfEnabled = async (): Promise<string | null> => {
    if (!shouldSaveAudio) return null;
    const filePath = `${ctx.user.id}/${Date.now()}-${crypto.randomUUID()}.${ext}`;
    const { error: uploadErr } = await ctx.supabase.storage
      .from("voice-recordings")
      .upload(filePath, audioBuffer, {
        contentType: cleanMime,
        upsert: false,
      });
    return uploadErr ? null : filePath;
  };

  if (saveOnly) {
    const storagePath = await uploadAudioIfEnabled();
    const { data: recRow, error: recErr } = await ctx.supabase
      .from("voice_recordings")
      .insert({
        user_id: ctx.user.id,
        storage_path: storagePath,
        mime_type: cleanMime,
        file_size_bytes: fileSize,
        duration_seconds: durationSeconds,
        transcription: browserTranscript || null,
        transcription_language: languageHint,
        transcription_provider: browserTranscript ? "browser" : null,
        status: browserTranscript ? "transcribed" : "recorded",
      })
      .select("id")
      .single();

    if (recErr || !recRow) {
      return NextResponse.json(
        { error: recErr?.message || "Failed to save recording." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      text: browserTranscript,
      provider: "browser",
      voiceRecordingId: recRow.id,
      storagePath,
    });
  }

  // Run Storage upload and Gemini AI transcription in parallel to minimize latency
  const storagePromise = uploadAudioIfEnabled();

  try {
    const [storagePath, result] = await Promise.all([
      storagePromise,
      transcribeAudioWithAI({
        audioBuffer,
        mimeType: cleanMime,
        languageHint,
      }),
    ]);

    const { data: recRow } = await ctx.supabase
      .from("voice_recordings")
      .insert({
        user_id: ctx.user.id,
        storage_path: storagePath,
        mime_type: cleanMime,
        file_size_bytes: fileSize,
        duration_seconds: durationSeconds,
        transcription: result.text,
        transcription_language: languageHint,
        transcription_provider: result.provider,
        status: "transcribed",
      })
      .select("id")
      .single();

    return NextResponse.json({
      text: result.text,
      provider: result.provider,
      voiceRecordingId: recRow?.id ?? null,
      storagePath,
    });
  } catch (err) {
    const storagePath = await storagePromise.catch(() => null);

    const { data: recRow } = await ctx.supabase
      .from("voice_recordings")
      .insert({
        user_id: ctx.user.id,
        storage_path: storagePath,
        mime_type: cleanMime,
        file_size_bytes: fileSize,
        duration_seconds: durationSeconds,
        transcription: browserTranscript || null,
        transcription_language: languageHint,
        transcription_provider: browserTranscript ? "browser" : null,
        status: err instanceof AINotConfiguredError || err instanceof AIQuotaExhaustedError ? "recorded" : "failed",
      })
      .select("id")
      .single();

    if (err instanceof AINotConfiguredError || err instanceof AIQuotaExhaustedError) {
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
          configured: !(err instanceof AINotConfiguredError),
          quotaExhausted: err instanceof AIQuotaExhaustedError,
          voiceRecordingId: recRow?.id ?? null,
          storagePath,
          browserTranscript: browserTranscript || null,
        },
        { status: err instanceof AIQuotaExhaustedError ? 429 : 503 }
      );
    }

    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Audio transcription failed.",
        voiceRecordingId: recRow?.id ?? null,
        storagePath,
      },
      { status: 502 }
    );
  }
}
