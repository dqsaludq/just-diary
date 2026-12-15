import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/supabase/server";
import { pushSubscriptionSchema } from "@/lib/validation/schemas";
import { ensureWebPushConfigured } from "@/lib/notifications/reminder-engine";

export async function POST(request: NextRequest) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  if (!ensureWebPushConfigured()) {
    return NextResponse.json(
      {
        error:
          "Web Push VAPID keys are not configured on the server. Run `npm run generate:vapid` and configure environment variables.",
        configured: false,
      },
      { status: 503 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = pushSubscriptionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid Web Push subscription", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const userAgent = request.headers.get("user-agent") || null;

  const { data, error } = await ctx.supabase
    .from("push_subscriptions")
    .upsert(
      {
        user_id: ctx.user.id,
        endpoint: parsed.data.endpoint,
        p256dh: parsed.data.keys.p256dh,
        auth: parsed.data.keys.auth,
        user_agent: userAgent,
        device_label: parsed.data.device_label || (userAgent?.includes("Mobile") ? "Android / Mobile Browser" : "Desktop Browser"),
        is_active: true,
        last_error: null,
      },
      { onConflict: "user_id,endpoint" }
    )
    .select("id, device_label, is_active")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await ctx.supabase
    .from("notification_preferences")
    .upsert({ user_id: ctx.user.id, browser_push_enabled: true }, { onConflict: "user_id" });

  return NextResponse.json({ subscribed: true, subscription: data });
}

export async function DELETE(request: NextRequest) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const body = await request.json().catch(() => ({}));
  const endpoint = typeof body?.endpoint === "string" ? body.endpoint : null;

  if (endpoint) {
    await ctx.supabase
      .from("push_subscriptions")
      .delete()
      .eq("user_id", ctx.user.id)
      .eq("endpoint", endpoint);
  } else {
    await ctx.supabase.from("push_subscriptions").delete().eq("user_id", ctx.user.id);
  }

  return NextResponse.json({ unsubscribed: true });
}
