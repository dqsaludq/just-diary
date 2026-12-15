import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/supabase/server";
import { calendarEventUpdateSchema } from "@/lib/validation/schemas";
import { deleteEventFromGoogle, pushLocalEventToGoogle } from "@/lib/google/calendar";
import type { CalendarEvent } from "@/types/database";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = calendarEventUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid event update", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { sync_to_google, ...updateFields } = parsed.data;
  const { data: updated, error } = await ctx.supabase
    .from("calendar_events")
    .update({
      ...updateFields,
      last_modified_source: "app",
      sync_status: "pending_push",
    })
    .eq("id", id)
    .eq("user_id", ctx.user.id)
    .select("*")
    .single<CalendarEvent>();

  if (error || !updated) {
    return NextResponse.json({ error: error?.message || "Event not found" }, { status: 404 });
  }

  let googleSync: { synced: boolean; reason?: string } = { synced: false };
  if (sync_to_google !== false && (updated.google_event_id || sync_to_google === true)) {
    googleSync = await pushLocalEventToGoogle(ctx.supabase, ctx.user.id, updated);
  }

  return NextResponse.json({ event: updated, googleSync });
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const { id } = await context.params;
  const { data: existing } = await ctx.supabase
    .from("calendar_events")
    .select("id, google_event_id, google_calendar_id")
    .eq("id", id)
    .eq("user_id", ctx.user.id)
    .maybeSingle<Pick<CalendarEvent, "id" | "google_event_id" | "google_calendar_id">>();

  if (!existing) {
    return NextResponse.json({ error: "Event not found" }, { status: 404 });
  }

  const deletedRemote = await deleteEventFromGoogle(ctx.supabase, ctx.user.id, existing);

  const { error } = await ctx.supabase
    .from("calendar_events")
    .delete()
    .eq("id", id)
    .eq("user_id", ctx.user.id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ deleted: true, deletedFromGoogle: deletedRemote });
}
