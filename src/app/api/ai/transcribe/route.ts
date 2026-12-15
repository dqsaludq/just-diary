import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/supabase/server";
import { checkRateLimit } from "@/lib/security/rate-limit";
import {
  AINotConfiguredError,
  AIQuotaExhaustedError,
  transcribeAudioWithAI,
} from "@/lib/ai/providers";

const MAX_AUDIO_BYTES = 50 * 1024 * 1024;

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

  const formData = await request.formData().catch(() => null);
  if (!formData) {
    return NextResponse.json({ error: "Invalid multipart form data." }, { status: 400 });
  }

  const file = formData.get("audio");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Missing 'audio' file field." }, { status: 400 });
  }

  if (file.size === 0 || file.size > MAX_AUDIO_BYTES) {
    return NextResponse.json(
      { error: "Audio file must be between 1 byte and 50 MB." },
      { status: 400 }
    );
  }

  const durationSeconds = Math.max(0, Math.round(Number(formData.get("durationSeconds") || 0)));
  const languageHint = String(formData.get("languageHint") || "ml-IN");
  const browserTranscript = String(formData.get("browserTranscript") || "").trim();

  const { data: profile } = await ctx.supabase
    .from("profiles")
    .select("save_original_audio")
    .eq("id", ctx.user.id)
    .maybeSingle();

  const shouldSaveAudio = profile?.save_original_audio ?? true;
  const arrayBuffer = await file.arrayBuffer();
  const audioBuffer = Buffer.from(arrayBuffer);
  const cleanMime = (file.type || "audio/webm").split(";")[0];
  const ext = cleanMime.includes("mp4") || cleanMime.includes("m4a")
    ? "m4a"
    : cleanMime.includes("ogg")
    ? "ogg"
    : cleanMime.includes("wav")
    ? "wav"
    : "webm";

  let storagePath: string | null = null;
  if (shouldSaveAudio) {
    const filePath = `${ctx.user.id}/${Date.now()}-${crypto.randomUUID()}.${ext}`;
    const { error: uploadErr } = await ctx.supabase.storage
      .from("voice-recordings")
      .upload(filePath, audioBuffer, {
        contentType: cleanMime,
        upsert: false,
      });

    if (!uploadErr) {
      storagePath = filePath;
    }
  }

  const { data: recRow, error: recErr } = await ctx.supabase
    .from("voice_recordings")
    .insert({
      user_id: ctx.user.id,
      storage_path: storagePath,
      mime_type: cleanMime,
      file_size_bytes: file.size,
      duration_seconds: durationSeconds,
      transcription: browserTranscript || null,
      transcription_language: languageHint,
      transcription_provider: browserTranscript ? "browser" : null,
      status: "recorded",
    })
    .select("*")
    .single();

  if (recErr || !recRow) {
    return NextResponse.json(
      { error: recErr?.message || "Failed to save recording metadata." },
      { status: 500 }
    );
  }

  try {
    const result = await transcribeAudioWithAI({
      audioBuffer,
      mimeType: cleanMime,
      languageHint,
    });

    await ctx.supabase
      .from("voice_recordings")
      .update({
        transcription: result.text,
        transcription_provider: result.provider,
        status: "transcribed",
      })
      .eq("id", recRow.id);

    return NextResponse.json({
      text: result.text,
      provider: result.provider,
      voiceRecordingId: recRow.id,
      storagePath,
    });
  } catch (err) {
    if (err instanceof AINotConfiguredError || err instanceof AIQuotaExhaustedError) {
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
          configured: !(err instanceof AINotConfiguredError),
          quotaExhausted: err instanceof AIQuotaExhaustedError,
          voiceRecordingId: recRow.id,
          storagePath,
          browserTranscript: browserTranscript || null,
        },
        { status: err instanceof AIQuotaExhaustedError ? 429 : 503 }
      );
    }

    await ctx.supabase
      .from("voice_recordings")
      .update({ status: "failed" })
      .eq("id", recRow.id);

    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Audio transcription failed.",
        voiceRecordingId: recRow.id,
        storagePath,
      },
      { status: 502 }
    );
  }
}
