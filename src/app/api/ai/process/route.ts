import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/supabase/server";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { aiProcessRequestSchema } from "@/lib/validation/schemas";
import {
  AINotConfiguredError,
  AIQuotaExhaustedError,
  generateStructuredAIJson,
} from "@/lib/ai/providers";
import {
  aiActionPlanSchema,
  buildAssistantSystemPrompt,
  enforcePlanSafetyAndPreferences,
} from "@/lib/ai/plan-schema";
import { fetchUserMemoryContext } from "@/lib/ai/memory";
import { commitAIPlanToDatabase } from "@/lib/ai/commit-plan";
import { DEFAULT_TIMEZONE } from "@/lib/datetime";
import { isDiaryDateAllowed } from "@/lib/tasks/recurrence";
import type { Profile } from "@/types/database";

export const maxDuration = 60;

function isMemoryQueryText(text: string): boolean {
  return (
    text.includes("?") ||
    /what\s+did|what\s+tasks|when\s+is|pending|last\s+week|last\s+month|yesterday|എന്തൊക്കെയാണ്|എത്ര\s*മണിക്ക്|കഴിഞ്ഞ|പെൻഡിംഗ്|എഴുതിയത്/i.test(
      text
    )
  );
}

export async function POST(request: NextRequest) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const rl = checkRateLimit(`ai-process:${ctx.user.id}`, 25, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Please wait a moment before sending another AI request." },
      { status: 429, headers: { "Retry-After": String(rl.resetAfterSeconds) } }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = aiProcessRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request payload", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { text, input_mode, voice_recording_id, entry_date, commit } = parsed.data;
  const sessionId = parsed.data.session_id || crypto.randomUUID();

  const [{ data: profile }, { data: notifPrefs }] = await Promise.all([
    ctx.supabase.from("profiles").select("*").eq("id", ctx.user.id).maybeSingle<Profile>(),
    ctx.supabase
      .from("notification_preferences")
      .select("browser_push_enabled")
      .eq("user_id", ctx.user.id)
      .maybeSingle(),
  ]);

  const tz = profile?.timezone || DEFAULT_TIMEZONE;
  const validDiaryDate =
    entry_date && isDiaryDateAllowed(entry_date, tz).allowed ? entry_date : undefined;

  // Send ONLY the minimum diary text necessary for AI extraction;
  // do NOT upload the entire diary history unless the user asks a memory question.
  let memoryContextText = "(Minimal mode: only current input provided.)";
  if (isMemoryQueryText(text)) {
    const memory = await fetchUserMemoryContext(ctx.supabase, ctx.user.id, text, tz);
    memoryContextText = memory.formattedContext;
  } else {
    const { data: contacts } = await ctx.supabase
      .from("contacts")
      .select("name")
      .eq("user_id", ctx.user.id)
      .limit(20);
    if (contacts && contacts.length > 0) {
      memoryContextText = `SAVED PEOPLE: ${contacts.map((c) => c.name).join(", ")}`;
    }
  }

  const systemPrompt = buildAssistantSystemPrompt({
    tz,
    primaryLanguage: profile?.primary_language || "ml",
    ambiguousBehavior: profile?.ai_ambiguous_meeting_behavior || "ask",
    defaultReminderMinutes: profile?.default_meeting_reminder_minutes ?? 60,
    secondaryReminderMinutes: profile?.secondary_meeting_reminder_minutes ?? 30,
    memoryContextText,
    diaryDate: validDiaryDate,
  });

  await ctx.supabase.from("ai_conversation_history").insert({
    user_id: ctx.user.id,
    session_id: sessionId,
    role: "user",
    content: text,
    input_mode,
    voice_recording_id: voice_recording_id ?? null,
  });

  try {
    const { data: rawJson, provider } = await generateStructuredAIJson<unknown>({
      systemPrompt,
      userPrompt: text,
    });

    const planParse = aiActionPlanSchema.safeParse(rawJson);
    if (!planParse.success) {
      return NextResponse.json(
        {
          error: "AI model returned an invalid structured plan.",
          issues: planParse.error.flatten(),
        },
        { status: 502 }
      );
    }

    const plan = enforcePlanSafetyAndPreferences(planParse.data, text, profile ?? {});

    const hasActionableItems =
      Boolean(plan.diaryEntry) ||
      plan.events.length > 0 ||
      plan.tasks.length > 0 ||
      plan.habits.length > 0 ||
      plan.reminders.length > 0 ||
      plan.taskUpdates.length > 0;

    const autoSaveEnabled = profile?.ai_auto_save_high_confidence ?? true;
    const shouldCommit =
      hasActionableItems &&
      !plan.needsClarification &&
      (commit === true || (commit !== false && autoSaveEnabled && plan.confidence >= 0.72));

    let createdRecords: Awaited<ReturnType<typeof commitAIPlanToDatabase>> = [];
    if (shouldCommit) {
      createdRecords = await commitAIPlanToDatabase({
        supabase: ctx.supabase,
        userId: ctx.user.id,
        plan,
        rawText: text,
        inputMode: input_mode,
        voiceRecordingId: voice_recording_id,
        overrideDiaryDate: validDiaryDate,
        profile: profile ?? {},
        browserPushEnabled: notifPrefs?.browser_push_enabled ?? false,
      });
    }

    await ctx.supabase.from("ai_conversation_history").insert({
      user_id: ctx.user.id,
      session_id: sessionId,
      role: "assistant",
      content: plan.clarificationQuestion || plan.reply,
      input_mode: "text",
      detected_intent: plan.primaryIntent,
      structured_output: plan,
      created_records: createdRecords,
    });

    return NextResponse.json({
      sessionId,
      provider,
      plan,
      committed: shouldCommit,
      createdRecords,
    });
  } catch (err) {
    if (err instanceof AINotConfiguredError) {
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
          configured: false,
          sessionId,
        },
        { status: 503 }
      );
    }

    if (err instanceof AIQuotaExhaustedError) {
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
          quotaExhausted: true,
          sessionId,
        },
        { status: 429 }
      );
    }

    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "AI processing failed.",
        sessionId,
      },
      { status: 502 }
    );
  }
}
