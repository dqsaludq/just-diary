import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { synchronizeGoogleCalendar } from "@/lib/google/calendar";

/**
 * Optional Google Calendar Push Webhook endpoint when deployed on HTTPS with watch channels.
 */
export async function POST(request: NextRequest) {
  const channelId = request.headers.get("x-goog-channel-id");
  const resourceId = request.headers.get("x-goog-resource-id");
  if (!channelId || !resourceId) {
    return NextResponse.json({ ignored: true }, { status: 200 });
  }

  const admin = createAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json({ error: "Admin DB client unavailable" }, { status: 503 });
  }

  const { data: integration } = await admin
    .from("google_integrations")
    .select("user_id")
    .eq("watch_channel_id", channelId)
    .eq("watch_resource_id", resourceId)
    .maybeSingle();

  if (integration?.user_id) {
    await synchronizeGoogleCalendar(admin, integration.user_id);
  }

  return NextResponse.json({ ok: true });
}
