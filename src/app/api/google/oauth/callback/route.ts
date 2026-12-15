import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/supabase/server";
import { getServerEnv } from "@/lib/env";
import { encryptSecret } from "@/lib/security/crypto";
import {
  createGoogleOAuthClient,
  isGoogleCalendarConfigured,
  synchronizeGoogleCalendar,
} from "@/lib/google/calendar";

export async function GET(request: NextRequest) {
  const env = getServerEnv();
  const settingsUrl = new URL("/settings", env.appUrl);

  const errorParam = request.nextUrl.searchParams.get("error");
  if (errorParam) {
    settingsUrl.searchParams.set("google_error", errorParam);
    return NextResponse.redirect(settingsUrl);
  }

  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const cookieState = request.cookies.get("sahayi_google_oauth_state")?.value;

  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.redirect(new URL("/login", env.appUrl));
  }

  if (!code || !state || !cookieState || cookieState !== `${ctx.user.id}:${state}`) {
    settingsUrl.searchParams.set("google_error", "invalid_oauth_state");
    return NextResponse.redirect(settingsUrl);
  }

  if (!isGoogleCalendarConfigured()) {
    settingsUrl.searchParams.set("google_error", "not_configured");
    return NextResponse.redirect(settingsUrl);
  }

  try {
    const oauthClient = createGoogleOAuthClient();
    const { tokens } = await oauthClient.getToken(code);

    if (!tokens.access_token) {
      settingsUrl.searchParams.set("google_error", "missing_access_token");
      return NextResponse.redirect(settingsUrl);
    }

    oauthClient.setCredentials(tokens);

    let googleEmail: string | null = null;
    let googleSub: string | null = null;
    try {
      const userInfoRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      });
      if (userInfoRes.ok) {
        const info = (await userInfoRes.json()) as { email?: string; id?: string };
        googleEmail = info.email ?? null;
        googleSub = info.id ?? null;
      }
    } catch {
      // Optional userinfo lookup
    }

    // Preserve existing refresh_token if Google did not re-issue one
    const { data: existing } = await ctx.supabase
      .from("google_integrations")
      .select("refresh_token_encrypted")
      .eq("user_id", ctx.user.id)
      .maybeSingle();

    const refreshEncrypted = tokens.refresh_token
      ? encryptSecret(tokens.refresh_token)
      : existing?.refresh_token_encrypted ?? null;

    await ctx.supabase.from("google_integrations").upsert(
      {
        user_id: ctx.user.id,
        google_email: googleEmail,
        google_account_sub: googleSub,
        calendar_id: "primary",
        access_token_encrypted: encryptSecret(tokens.access_token),
        refresh_token_encrypted: refreshEncrypted,
        token_expires_at: tokens.expiry_date
          ? new Date(tokens.expiry_date).toISOString()
          : null,
        scopes: tokens.scope ? tokens.scope.split(" ") : [],
        auto_sync_enabled: true,
        last_sync_status: "connected",
        last_sync_error: null,
      },
      { onConflict: "user_id" }
    );

    // Perform initial sync right away
    await synchronizeGoogleCalendar(ctx.supabase, ctx.user.id);

    settingsUrl.searchParams.set("google_connected", "1");
    const response = NextResponse.redirect(settingsUrl);
    response.cookies.delete("sahayi_google_oauth_state");
    return response;
  } catch (err) {
    settingsUrl.searchParams.set(
      "google_error",
      err instanceof Error ? err.message : "oauth_callback_failed"
    );
    return NextResponse.redirect(settingsUrl);
  }
}
