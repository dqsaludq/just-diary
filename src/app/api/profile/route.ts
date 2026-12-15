import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/supabase/server";
import { getIntegrationStatusSummary } from "@/lib/env";
import { profileUpdateSchema } from "@/lib/validation/schemas";

export async function GET() {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const [{ data: profile }, { data: notificationPreferences }, { data: googleIntegration }] =
    await Promise.all([
      ctx.supabase.from("profiles").select("*").eq("id", ctx.user.id).maybeSingle(),
      ctx.supabase
        .from("notification_preferences")
        .select("*")
        .eq("user_id", ctx.user.id)
        .maybeSingle(),
      ctx.supabase
        .from("google_integrations")
        .select(
          "google_email, calendar_id, auto_sync_enabled, last_synced_at, last_sync_status, last_sync_error"
        )
        .eq("user_id", ctx.user.id)
        .maybeSingle(),
    ]);

  return NextResponse.json({
    user: { id: ctx.user.id, email: ctx.user.email },
    profile,
    notificationPreferences,
    googleIntegration: googleIntegration
      ? { connected: true, ...googleIntegration }
      : {
          connected: false,
          google_email: null,
          calendar_id: "primary",
          auto_sync_enabled: false,
          last_synced_at: null,
          last_sync_status: "disconnected",
          last_sync_error: null,
        },
    integrations: getIntegrationStatusSummary(),
  });
}

export async function PATCH(request: NextRequest) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const body = await request.json().catch(() => null);
  const parsed = profileUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid profile update payload", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { data, error } = await ctx.supabase
    .from("profiles")
    .upsert({ id: ctx.user.id, email: ctx.user.email, ...parsed.data }, { onConflict: "id" })
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ profile: data });
}
