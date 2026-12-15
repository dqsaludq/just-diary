import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const sessionId = request.nextUrl.searchParams.get("sessionId");
  let query = ctx.supabase
    .from("ai_conversation_history")
    .select("*")
    .eq("user_id", ctx.user.id)
    .order("created_at", { ascending: true })
    .limit(100);

  if (sessionId) {
    query = query.eq("session_id", sessionId);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ messages: data ?? [] });
}
