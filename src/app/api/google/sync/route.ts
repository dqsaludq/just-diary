import { NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/supabase/server";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { isGoogleCalendarConfigured, synchronizeGoogleCalendar } from "@/lib/google/calendar";

export async function POST() {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const rl = checkRateLimit(`google-sync:${ctx.user.id}`, 15, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Sync rate limit reached." }, { status: 429 });
  }

  if (!isGoogleCalendarConfigured()) {
    return NextResponse.json(
      { error: "Google Calendar integration is not configured.", configured: false },
      { status: 503 }
    );
  }

  const summary = await synchronizeGoogleCalendar(ctx.supabase, ctx.user.id);
  return NextResponse.json({ ok: summary.errors.length === 0, summary });
}
