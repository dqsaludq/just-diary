import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/supabase/server";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const { id } = await context.params;
  const { data: rec } = await ctx.supabase
    .from("voice_recordings")
    .select("storage_path, mime_type")
    .eq("id", id)
    .eq("user_id", ctx.user.id)
    .maybeSingle();

  if (!rec?.storage_path) {
    return NextResponse.json({ error: "Audio recording not found" }, { status: 404 });
  }

  const { data, error } = await ctx.supabase.storage
    .from("voice-recordings")
    .createSignedUrl(rec.storage_path, 3600);

  if (error || !data?.signedUrl) {
    return NextResponse.json({ error: error?.message || "Could not sign audio URL" }, { status: 500 });
  }

  return NextResponse.json({ url: data.signedUrl, mimeType: rec.mime_type });
}
