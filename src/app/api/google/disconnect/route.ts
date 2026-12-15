import { NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/supabase/server";
import { disconnectGoogleCalendar } from "@/lib/google/calendar";

export async function POST() {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  await disconnectGoogleCalendar(ctx.supabase, ctx.user.id);
  return NextResponse.json({ disconnected: true });
}
