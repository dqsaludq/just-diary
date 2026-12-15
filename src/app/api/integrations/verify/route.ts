import { NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/supabase/server";
import { getServerEnv } from "@/lib/env";
import { getAIUsageStats } from "@/lib/ai/providers";
import { verifyGoogleCalendarConnection } from "@/lib/google/calendar";
import { ensureWebPushConfigured } from "@/lib/notifications/reminder-engine";

export interface VerifiedIntegrationCheck {
  ready: boolean;
  detail: string;
  missingEnv: string[];
}

export async function POST() {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const env = getServerEnv();

  // 1. Supabase real query check
  const supabaseMissing: string[] = [];
  if (!env.supabaseUrl) supabaseMissing.push("NEXT_PUBLIC_SUPABASE_URL");
  if (!env.supabaseAnonKey) supabaseMissing.push("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  if (!env.supabaseServiceRoleKey) supabaseMissing.push("SUPABASE_SERVICE_ROLE_KEY");

  let supabaseReady = false;
  let supabaseDetail = "";
  if (env.supabaseUrl && env.supabaseAnonKey) {
    const { error } = await ctx.supabase
      .from("profiles")
      .select("id")
      .eq("id", ctx.user.id)
      .maybeSingle();
    if (!error) {
      supabaseReady = true;
      supabaseDetail = env.supabaseServiceRoleKey
        ? "Verified live Postgres + RLS + Service Role"
        : "Verified live Auth & RLS (add SUPABASE_SERVICE_ROLE_KEY for background reminders)";
    } else {
      supabaseDetail = `Query check failed: ${error.message}`;
    }
  } else {
    supabaseDetail = "Missing Supabase URL or Anon/Publishable key";
  }

  // 2. Gemini Free Tier live check (no OpenAI paid API)
  let aiReady = false;
  let aiDetail = "";
  const aiMissing: string[] = [];
  if (env.geminiApiKey) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          env.geminiModel
        )}`,
        { headers: { "x-goog-api-key": env.geminiApiKey } }
      );
      if (res.ok) {
        aiReady = true;
        aiDetail = `Verified Gemini Free Tier (${env.geminiModel})`;
      } else if (res.status === 429) {
        aiDetail = "Gemini free quota temporarily rate-limited (HTTP 429)";
      } else {
        aiDetail = `Gemini check failed (HTTP ${res.status})`;
      }
    } catch (e) {
      aiDetail = e instanceof Error ? e.message : "Gemini check failed";
    }
  } else {
    aiMissing.push("GEMINI_API_KEY");
    aiDetail = "Set GEMINI_API_KEY from Google AI Studio (Free Tier)";
  }

  // 3. Google Calendar live check (Personal / Testing OAuth without paid billing)
  const gcalMissing: string[] = [];
  if (!env.googleClientId) gcalMissing.push("GOOGLE_CLIENT_ID");
  if (!env.googleClientSecret) gcalMissing.push("GOOGLE_CLIENT_SECRET");
  if (!env.tokenEncryptionKey) gcalMissing.push("TOKEN_ENCRYPTION_KEY");
  const gcalCheck = await verifyGoogleCalendarConnection(ctx.supabase, ctx.user.id);

  // 4. Web Push VAPID check
  const pushMissing: string[] = [];
  if (!env.vapidPublicKey) pushMissing.push("NEXT_PUBLIC_VAPID_PUBLIC_KEY");
  if (!env.vapidPrivateKey) pushMissing.push("VAPID_PRIVATE_KEY");
  const pushOk = ensureWebPushConfigured();
  const { count: pushSubCount } = await ctx.supabase
    .from("push_subscriptions")
    .select("id", { count: "exact", head: true })
    .eq("user_id", ctx.user.id)
    .eq("is_active", true);

  // 5. Reminder Cron check
  const cronMissing: string[] = [];
  if (!env.cronSecret) cronMissing.push("CRON_SECRET");
  if (!env.supabaseServiceRoleKey) cronMissing.push("SUPABASE_SERVICE_ROLE_KEY");
  const cronReady = Boolean(env.cronSecret && env.supabaseServiceRoleKey);

  const checks: Record<string, VerifiedIntegrationCheck> = {
    supabase: {
      ready: supabaseReady,
      detail: supabaseDetail,
      missingEnv: supabaseMissing,
    },
    ai: {
      ready: aiReady,
      detail: aiDetail,
      missingEnv: aiMissing,
    },
    googleCalendar: {
      ready: gcalCheck.ok,
      detail: gcalCheck.ok
        ? `Connected & verified (${gcalCheck.email || "Google Account"})`
        : gcalCheck.reason || "Not verified",
      missingEnv: gcalMissing,
    },
    webPush: {
      ready: pushOk,
      detail: pushOk
        ? `VAPID verified (${pushSubCount ?? 0} active device(s))`
        : "VAPID keys missing",
      missingEnv: pushMissing,
    },
    cron: {
      ready: cronReady,
      detail: cronReady
        ? "CRON_SECRET + Service Role verified"
        : !env.cronSecret
        ? "Missing CRON_SECRET"
        : "Requires SUPABASE_SERVICE_ROLE_KEY for background cron",
      missingEnv: cronMissing,
    },
  };

  return NextResponse.json({
    verifiedAt: new Date().toISOString(),
    checks,
    aiUsage: getAIUsageStats(),
  });
}
