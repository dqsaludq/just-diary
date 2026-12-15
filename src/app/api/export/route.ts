import { NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/supabase/server";

export async function GET() {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const [
    profileRes,
    diaryRes,
    tasksRes,
    eventsRes,
    remindersRes,
    prefsRes,
  ] = await Promise.all([
    ctx.supabase.from("profiles").select("*").eq("id", ctx.user.id).maybeSingle(),
    ctx.supabase.from("diary_entries").select("*").eq("user_id", ctx.user.id),
    ctx.supabase.from("tasks").select("*").eq("user_id", ctx.user.id),
    ctx.supabase.from("calendar_events").select("*").eq("user_id", ctx.user.id),
    ctx.supabase.from("reminders").select("*").eq("user_id", ctx.user.id),
    ctx.supabase.from("notification_preferences").select("*").eq("user_id", ctx.user.id).maybeSingle(),
  ]);

  const payload = {
    exportedAt: new Date().toISOString(),
    app: "Just Diary",
    profile: profileRes.data,
    notificationPreferences: prefsRes.data,
    diaryEntries: diaryRes.data ?? [],
    tasks: tasksRes.data ?? [],
    calendarEvents: eventsRes.data ?? [],
    reminders: remindersRes.data ?? [],
  };

  return new NextResponse(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="just-diary-export-${new Date().toISOString().slice(0, 10)}.json"`,
    },
  });
}
