import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/supabase/server";
import { diaryUpdateSchema } from "@/lib/validation/schemas";
import { DEFAULT_TIMEZONE } from "@/lib/datetime";
import { isDiaryDateAllowed } from "@/lib/tasks/recurrence";
import type { DiaryAttachment } from "@/types/database";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const { id } = await context.params;
  const { data, error } = await ctx.supabase
    .from("diary_entries")
    .select("*, voice_recording:voice_recordings(*), attachments:diary_attachments(*)")
    .eq("id", id)
    .eq("user_id", ctx.user.id)
    .maybeSingle();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Diary entry not found" }, { status: 404 });

  return NextResponse.json({ entry: data });
}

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
  const parsed = diaryUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid diary update", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  if (parsed.data.entry_date) {
    const { data: profile } = await ctx.supabase
      .from("profiles")
      .select("timezone")
      .eq("id", ctx.user.id)
      .maybeSingle();
    const tz = profile?.timezone || DEFAULT_TIMEZONE;
    const dateCheck = isDiaryDateAllowed(parsed.data.entry_date, tz);
    if (!dateCheck.allowed) {
      return NextResponse.json({ error: dateCheck.reason }, { status: 400 });
    }
  }

  const { data, error } = await ctx.supabase
    .from("diary_entries")
    .update(parsed.data)
    .eq("id", id)
    .eq("user_id", ctx.user.id)
    .select("*, voice_recording:voice_recordings(*), attachments:diary_attachments(*)")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ entry: data });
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
    .from("diary_entries")
    .select(
      "id, voice_recording:voice_recordings(id, storage_path), attachments:diary_attachments(storage_path)"
    )
    .eq("id", id)
    .eq("user_id", ctx.user.id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: "Diary entry not found" }, { status: 404 });
  }

  const vr = Array.isArray(existing.voice_recording)
    ? existing.voice_recording[0]
    : existing.voice_recording;
  const attachments = (existing.attachments ?? []) as Array<Pick<DiaryAttachment, "storage_path">>;

  const { error } = await ctx.supabase
    .from("diary_entries")
    .delete()
    .eq("id", id)
    .eq("user_id", ctx.user.id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  if (vr?.storage_path) {
    await ctx.supabase.storage.from("voice-recordings").remove([vr.storage_path]);
  }
  if (vr?.id) {
    await ctx.supabase
      .from("voice_recordings")
      .delete()
      .eq("id", vr.id)
      .eq("user_id", ctx.user.id);
  }
  if (attachments.length > 0) {
    await ctx.supabase.storage
      .from("diary-attachments")
      .remove(attachments.map((a) => a.storage_path));
  }

  return NextResponse.json({ deleted: true });
}
