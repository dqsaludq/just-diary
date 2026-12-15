import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/supabase/server";

const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
]);

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const { id: diaryEntryId } = await context.params;
  const { data: diaryEntry } = await ctx.supabase
    .from("diary_entries")
    .select("id")
    .eq("id", diaryEntryId)
    .eq("user_id", ctx.user.id)
    .maybeSingle();

  if (!diaryEntry) {
    return NextResponse.json({ error: "Diary entry not found" }, { status: 404 });
  }

  const formData = await request.formData().catch(() => null);
  const file = formData?.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Missing 'file' field." }, { status: 400 });
  }

  if (file.size === 0 || file.size > MAX_ATTACHMENT_BYTES) {
    return NextResponse.json(
      { error: "File must be between 1 byte and 15 MB." },
      { status: 400 }
    );
  }

  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    return NextResponse.json(
      { error: "Only JPG, PNG, WebP, GIF, and PDF attachments are supported." },
      { status: 400 }
    );
  }

  const ext = file.name.split(".").pop()?.toLowerCase() || "bin";
  const storagePath = `${ctx.user.id}/${diaryEntryId}/${crypto.randomUUID()}.${ext}`;
  const buffer = Buffer.from(await file.arrayBuffer());

  const { error: uploadErr } = await ctx.supabase.storage
    .from("diary-attachments")
    .upload(storagePath, buffer, { contentType: file.type, upsert: false });

  if (uploadErr) {
    return NextResponse.json({ error: uploadErr.message }, { status: 500 });
  }

  const { data: row, error: dbErr } = await ctx.supabase
    .from("diary_attachments")
    .insert({
      user_id: ctx.user.id,
      diary_entry_id: diaryEntryId,
      storage_path: storagePath,
      file_name: file.name,
      mime_type: file.type,
      file_size_bytes: file.size,
    })
    .select("*")
    .single();

  if (dbErr || !row) {
    await ctx.supabase.storage.from("diary-attachments").remove([storagePath]);
    return NextResponse.json({ error: dbErr?.message || "Failed to record attachment" }, { status: 500 });
  }

  const { data: signed } = await ctx.supabase.storage
    .from("diary-attachments")
    .createSignedUrl(storagePath, 3600);

  return NextResponse.json(
    { attachment: { ...row, signed_url: signed?.signedUrl ?? null } },
    { status: 201 }
  );
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const { id: diaryEntryId } = await context.params;
  const attachmentId = request.nextUrl.searchParams.get("attachmentId");
  if (!attachmentId) {
    return NextResponse.json({ error: "attachmentId required" }, { status: 400 });
  }

  const { data: att } = await ctx.supabase
    .from("diary_attachments")
    .select("id, storage_path")
    .eq("id", attachmentId)
    .eq("diary_entry_id", diaryEntryId)
    .eq("user_id", ctx.user.id)
    .maybeSingle();

  if (!att) {
    return NextResponse.json({ error: "Attachment not found" }, { status: 404 });
  }

  await ctx.supabase.from("diary_attachments").delete().eq("id", att.id).eq("user_id", ctx.user.id);
  await ctx.supabase.storage.from("diary-attachments").remove([att.storage_path]);

  return NextResponse.json({ deleted: true });
}
