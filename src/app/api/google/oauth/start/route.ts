import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/supabase/server";
import { getServerEnv } from "@/lib/env";
import {
  GOOGLE_CALENDAR_SCOPES,
  createGoogleOAuthClient,
  isGoogleCalendarConfigured,
} from "@/lib/google/calendar";

export async function GET() {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  if (!isGoogleCalendarConfigured()) {
    return NextResponse.json(
      {
        error:
          "Google Calendar OAuth is not configured. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and TOKEN_ENCRYPTION_KEY.",
        configured: false,
      },
      { status: 503 }
    );
  }

  const oauthClient = createGoogleOAuthClient();
  const state = crypto.randomBytes(24).toString("hex");

  const authUrl = oauthClient.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: GOOGLE_CALENDAR_SCOPES,
    state,
    login_hint: ctx.user.email ?? undefined,
    include_granted_scopes: true,
  });

  const response = NextResponse.redirect(authUrl);
  const env = getServerEnv();
  response.cookies.set("sahayi_google_oauth_state", `${ctx.user.id}:${state}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.appUrl.startsWith("https://"),
    path: "/",
    maxAge: 600,
  });

  return response;
}
