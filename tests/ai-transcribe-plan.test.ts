import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AINotConfiguredError,
  AIQuotaExhaustedError,
  generateStructuredAIJson,
  getAIUsageStats,
  transcribeAudioWithAI,
} from "@/lib/ai/providers";
import { buildAssistantSystemPrompt } from "@/lib/ai/plan-schema";

describe("Just Diary AI: Malayalam Voice Transcription, Gemini Free Tier & Quota Safety", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("never fakes transcription or NLU responses when GEMINI_API_KEY is missing", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");

    await expect(
      transcribeAudioWithAI({
        audioBuffer: Buffer.from("audio"),
        mimeType: "audio/webm",
        languageHint: "ml-IN",
      })
    ).rejects.toBeInstanceOf(AINotConfiguredError);

    await expect(
      generateStructuredAIJson({
        systemPrompt: "sys",
        userPrompt: "usr",
      })
    ).rejects.toBeInstanceOf(AINotConfiguredError);
  });

  it("transcribes Malayalam and mixed Malayalam-English speech via Gemini Free Tier adapter", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-gemini-key");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: "നാളെ രാവിലെ 10 മണിക്ക് client meeting ഉണ്ട്, അതിന് documents ready ആക്കണം.",
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const res = await transcribeAudioWithAI({
      audioBuffer: Buffer.from("fake-webm-bytes"),
      mimeType: "audio/webm;codecs=opus",
      languageHint: "ml-IN",
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(res.provider).toBe("gemini");
    expect(res.text).toContain("client meeting");
    expect(res.text).toContain("നാളെ രാവിലെ 10 മണിക്ക്");
  });

  it("throws AIQuotaExhaustedError and tracks quota hits on Gemini 429 rate limit", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-gemini-key");
    const beforeHits = getAIUsageStats().quotaHitsToday;

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { status: "RESOURCE_EXHAUSTED" } }), {
        status: 429,
        headers: { "Content-Type": "application/json" },
      })
    );

    await expect(
      generateStructuredAIJson({
        systemPrompt: "sys",
        userPrompt: "ഇന്ന് ബാങ്കിൽ പോയി.",
      })
    ).rejects.toBeInstanceOf(AIQuotaExhaustedError);

    const after = getAIUsageStats();
    expect(after.quotaHitsToday).toBe(beforeHits + 1);
    expect(after.requestsToday).toBeGreaterThanOrEqual(1);
  });

  it("embeds Just Diary branding, grounding & Asia/Kolkata calendar lookup in AI prompt", () => {
    const prompt = buildAssistantSystemPrompt({
      tz: "Asia/Kolkata",
      primaryLanguage: "ml",
      ambiguousBehavior: "ask",
      defaultReminderMinutes: 60,
      secondaryReminderMinutes: 30,
      memoryContextText: "TASKS:\n- [id:1] \"Call supplier\" | status:pending",
    });

    expect(prompt).toContain("Just Diary");
    expect(prompt).toContain("Asia/Kolkata");
    expect(prompt).toContain("GROUNDED MEMORY");
    expect(prompt).toContain("Call supplier");
    expect(prompt).toContain("UPCOMING CALENDAR LOOKUP");
  });
});
