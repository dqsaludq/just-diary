import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedContext } from "@/lib/supabase/server";
import { aiActionPlanSchema, enforcePlanSafetyAndPreferences } from "@/lib/ai/plan-schema";
import { commitAIPlanToDatabase } from "@/lib/ai/commit-plan";
import { isoDateSchema } from "@/lib/validation/schemas";
import type { Profile } from "@/types/database";

const commitBodySchema = z.object({
  plan: aiActionPlanSchema,
  rawText: z.string().min(1),
  inputMode: z.enum(["text", "voice"]).default("text"),
  voiceRecordingId: z.string().uuid().nullable().optional(),
  overrideDiaryDate: isoDateSchema.optional(),
});

export async function POST(request: NextRequest) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const body = await request.json().catch(() => null);
  const parsed = commitBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid commit payload", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const [{ data: profile }, { data: notifPrefs }] = await Promise.all([
    ctx.supabase.from("profiles").select("*").eq("id", ctx.user.id).maybeSingle<Profile>(),
    ctx.supabase
      .from("notification_preferences")
      .select("browser_push_enabled")
      .eq("user_id", ctx.user.id)
      .maybeSingle(),
  ]);

  const validatedPlan = enforcePlanSafetyAndPreferences(
    parsed.data.plan,
    parsed.data.rawText,
    profile ?? {}
  );

  const createdRecords = await commitAIPlanToDatabase({
    supabase: ctx.supabase,
    userId: ctx.user.id,
    plan: validatedPlan,
    rawText: parsed.data.rawText,
    inputMode: parsed.data.inputMode,
    voiceRecordingId: parsed.data.voiceRecordingId,
    overrideDiaryDate: parsed.data.overrideDiaryDate,
    profile: profile ?? {},
    browserPushEnabled: notifPrefs?.browser_push_enabled ?? false,
  });

  return NextResponse.json({
    committed: true,
    createdRecords,
  });
}
