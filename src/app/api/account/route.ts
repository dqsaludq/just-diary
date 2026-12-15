import { NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export async function DELETE() {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const admin = createAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json(
      {
        error:
          "SUPABASE_SERVICE_ROLE_KEY is required on the server to permanently delete user auth accounts.",
      },
      { status: 503 }
    );
  }

  // Delete stored audio objects for this user first
  const { data: recordings } = await ctx.supabase
    .from("voice_recordings")
    .select("storage_path")
    .eq("user_id", ctx.user.id);

  const paths = (recordings ?? [])
    .map((r) => r.storage_path)
    .filter((p): p is string => Boolean(p));

  if (paths.length > 0) {
    await admin.storage.from("voice-recordings").remove(paths);
  }

  const { error } = await admin.auth.admin.deleteUser(ctx.user.id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  await ctx.supabase.auth.signOut();
  return NextResponse.json({ deleted: true });
}
