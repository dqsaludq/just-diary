import type { IntegrationStatusSummary } from "@/types/database";

export function getPublicSupabaseEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    "";
  return {
    url,
    anonKey,
    isConfigured: Boolean(url && anonKey),
  };
}

export function getServerEnv() {
  const pub = getPublicSupabaseEnv();
  const serviceRoleKey =
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    "";
  const geminiApiKey = process.env.GEMINI_API_KEY?.trim() || "";
  const geminiModel = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
  const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim() || "";
  const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() || "";
  const appUrl =
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000");
  const googleRedirectUri =
    process.env.GOOGLE_REDIRECT_URI?.trim() || `${appUrl}/api/google/oauth/callback`;
  const tokenEncryptionKey = process.env.TOKEN_ENCRYPTION_KEY?.trim() || "";
  const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || "";
  const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY?.trim() || "";
  const vapidSubject = process.env.VAPID_SUBJECT?.trim() || "mailto:admin@example.com";
  const cronSecret = process.env.CRON_SECRET?.trim() || "";

  return {
    appUrl,
    supabaseUrl: pub.url,
    supabaseAnonKey: pub.anonKey,
    supabaseServiceRoleKey: serviceRoleKey,
    geminiApiKey,
    geminiModel,
    googleClientId,
    googleClientSecret,
    googleRedirectUri,
    tokenEncryptionKey,
    vapidPublicKey,
    vapidPrivateKey,
    vapidSubject,
    cronSecret,
  };
}

export function getIntegrationStatusSummary(): IntegrationStatusSummary {
  const env = getServerEnv();
  const geminiConfigured = Boolean(env.geminiApiKey);

  return {
    supabase: {
      configured: Boolean(env.supabaseUrl && env.supabaseAnonKey),
      hasServiceRole: Boolean(env.supabaseServiceRoleKey),
    },
    ai: {
      configured: geminiConfigured,
      provider: geminiConfigured ? "gemini" : "none",
      geminiConfigured,
      openaiConfigured: false,
    },
    googleCalendar: {
      configured: Boolean(env.googleClientId && env.googleClientSecret && env.tokenEncryptionKey),
      hasEncryptionKey: Boolean(env.tokenEncryptionKey),
    },
    webPush: {
      configured: Boolean(env.vapidPublicKey && env.vapidPrivateKey),
      vapidPublicKeyPresent: Boolean(env.vapidPublicKey),
    },
    cron: {
      configured: Boolean(env.cronSecret),
    },
  };
}
