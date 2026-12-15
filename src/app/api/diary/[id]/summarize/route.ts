import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/supabase/server";
import { AINotConfiguredError, generateTextWithAI } from "@/lib/ai/providers";
import { checkRateLimit } from "@/lib/security/rate-limit";

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx.ok) {
    return NextResponse.json({ error: ctx.error, code: ctx.code }, { status: ctx.status });
  }

  const rl = checkRateLimit(`diary-summarize:${ctx.user.id}`, 15, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const { id } = await context.params;
  const { data: entry, error } = await ctx.supabase
    .from("diary_entries")
    .select("*")
    .eq("id", id)
    .eq("user_id", ctx.user.id)
    .maybeSingle();

  if (error || !entry) {
    return NextResponse.json({ error: "Diary entry not found" }, { status: 404 });
  }

  try {
    const { text: summary } = await generateTextWithAI({
      systemPrompt:
        "You summarize personal diary entries concisely in the same primary language as the entry (Malayalam or mixed Malayalam-English). Extract key points, decisions, and feelings in 2-4 crisp bullet points or a short paragraph. Never invent facts.",
      userPrompt: entry.content,
      temperature: 0.2,
    });

    const { data: updated } = await ctx.supabase
      .from("diary_entries")
      .update({ summary })
      .eq("id", id)
      .eq("user_id", ctx.user.id)
      .select("*, voice_recording:voice_recordings(*)")
      .single();

    return NextResponse.json({ summary, entry: updated });
  } catch (err) {
    if (err instanceof AINotConfiguredError) {
      return NextResponse.json(
        { error: err.message, code: err.code, configured: false },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Summarization failed" },
      { status: 502 }
    );
  }
}
