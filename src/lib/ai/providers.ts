import { getServerEnv } from "@/lib/env";
import { extractJsonFromModelOutput } from "@/lib/utils";

export class AINotConfiguredError extends Error {
  readonly code = "AI_NOT_CONFIGURED";
  constructor(
    message: string = "Gemini AI API key is not configured. Set GEMINI_API_KEY from Google AI Studio (Free Tier)."
  ) {
    super(message);
    this.name = "AINotConfiguredError";
  }
}

export class AIQuotaExhaustedError extends Error {
  readonly code = "AI_QUOTA_EXHAUSTED";
  constructor(
    message: string = "Google Gemini free tier rate limit or quota is exhausted right now. Manual Diary, Tasks, and Calendar continue working normally."
  ) {
    super(message);
    this.name = "AIQuotaExhaustedError";
  }
}

export interface AIUsageStats {
  date: string;
  requestsToday: number;
  quotaHitsToday: number;
  lastError: string | null;
  model: string;
}

const usageTracker = {
  date: new Date().toISOString().slice(0, 10),
  requestsToday: 0,
  quotaHitsToday: 0,
  lastError: null as string | null,
};

function trackRequest() {
  const today = new Date().toISOString().slice(0, 10);
  if (usageTracker.date !== today) {
    usageTracker.date = today;
    usageTracker.requestsToday = 0;
    usageTracker.quotaHitsToday = 0;
    usageTracker.lastError = null;
  }
  usageTracker.requestsToday += 1;
}

function trackQuotaHit(msg: string) {
  usageTracker.quotaHitsToday += 1;
  usageTracker.lastError = msg;
}

export function getAIUsageStats(): AIUsageStats {
  const env = getServerEnv();
  return {
    date: usageTracker.date,
    requestsToday: usageTracker.requestsToday,
    quotaHitsToday: usageTracker.quotaHitsToday,
    lastError: usageTracker.lastError,
    model: env.geminiModel,
  };
}

function handleGeminiErrorResponse(status: number, bodyText: string, contextLabel: string): never {
  if (
    status === 429 ||
    bodyText.includes("RESOURCE_EXHAUSTED") ||
    bodyText.toLowerCase().includes("quota")
  ) {
    const msg =
      "Google Gemini free tier quota or rate limit exceeded. Manual Diary, Tasks, and Calendar continue working normally.";
    trackQuotaHit(msg);
    throw new AIQuotaExhaustedError(msg);
  }
  usageTracker.lastError = `${contextLabel} error (${status})`;
  throw new Error(`${contextLabel} error (${status}): ${bodyText}`);
}

function buildGeminiGenerationConfig(temperature: number, jsonMode: boolean, model: string) {
  const config: Record<string, unknown> = { temperature };
  if (jsonMode) {
    config.responseMimeType = "application/json";
  }
  // Disable internal reasoning tokens on Gemini 2.5 Flash for fast <1.5s voice/NLU responses
  if (model.includes("2.5")) {
    config.thinkingConfig = { thinkingBudget: 0 };
  }
  return config;
}

export interface TranscriptionResult {
  text: string;
  provider: "gemini";
  detectedLanguage?: string;
}

export async function transcribeAudioWithAI(params: {
  audioBuffer: Buffer;
  mimeType: string;
  languageHint?: string;
}): Promise<TranscriptionResult> {
  const env = getServerEnv();
  const cleanMime = params.mimeType.split(";")[0]?.trim() || "audio/webm";

  if (!env.geminiApiKey) {
    throw new AINotConfiguredError();
  }

  trackRequest();

  const prompt = [
    "Transcribe the attached voice recording accurately.",
    "The speaker speaks primarily in Malayalam (ml-IN), often mixing English words naturally.",
    "Write Malayalam words in Malayalam Unicode script (മലയാളം) and keep English words in English.",
    "Output ONLY the clean verbatim transcription text.",
  ].join("\n");

  if (params.audioBuffer.byteLength <= 15 * 1024 * 1024) {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        env.geminiModel
      )}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": env.geminiApiKey,
        },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                {
                  inline_data: {
                    mime_type: cleanMime,
                    data: params.audioBuffer.toString("base64"),
                  },
                },
              ],
            },
          ],
          generationConfig: buildGeminiGenerationConfig(0.1, false, env.geminiModel),
        }),
      }
    );

    if (!response.ok) {
      handleGeminiErrorResponse(response.status, await response.text(), "Gemini transcription");
    }

    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text =
      data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim() ?? "";
    usageTracker.lastError = null;
    return {
      text,
      provider: "gemini",
      detectedLanguage: params.languageHint || "ml-IN",
    };
  }

  // Resumable upload for long recordings > 15MB
  const initRes = await fetch("https://generativelanguage.googleapis.com/upload/v1beta/files", {
    method: "POST",
    headers: {
      "x-goog-api-key": env.geminiApiKey,
      "X-Goog-Upload-Protocol": "resumable",
        "X-Goog-Upload-Command": "start",
        "X-Goog-Upload-Header-Content-Length": String(params.audioBuffer.byteLength),
        "X-Goog-Upload-Header-Content-Type": cleanMime,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ file: { display_name: `recording-${Date.now()}` } }),
    }
  );

  if (!initRes.ok) {
    handleGeminiErrorResponse(initRes.status, await initRes.text(), "Gemini upload init");
  }
  const uploadUrl = initRes.headers.get("x-goog-upload-url");
  if (!uploadUrl) throw new Error("Gemini upload URL missing.");

  const uploadRes = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      "Content-Length": String(params.audioBuffer.byteLength),
      "X-Goog-Upload-Offset": "0",
      "X-Goog-Upload-Command": "upload, finalize",
    },
    body: new Uint8Array(params.audioBuffer),
  });

  if (!uploadRes.ok) {
    handleGeminiErrorResponse(uploadRes.status, await uploadRes.text(), "Gemini upload");
  }

  const uploadedJson = (await uploadRes.json()) as { file?: { uri?: string } };
  const fileUri = uploadedJson.file?.uri;
  if (!fileUri) throw new Error("Gemini uploaded file URI missing.");

  const genRes = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      env.geminiModel
    )}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": env.geminiApiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [{ text: prompt }, { file_data: { mime_type: cleanMime, file_uri: fileUri } }],
          },
        ],
        generationConfig: buildGeminiGenerationConfig(0.1, false, env.geminiModel),
      }),
    }
  );

  if (!genRes.ok) {
    handleGeminiErrorResponse(genRes.status, await genRes.text(), "Gemini transcription");
  }

  const genData = (await genRes.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text =
    genData.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim() ?? "";
  usageTracker.lastError = null;
  return { text, provider: "gemini", detectedLanguage: params.languageHint || "ml-IN" };
}

export async function generateStructuredAIJson<T>(params: {
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
}): Promise<{ data: T; provider: "gemini" }> {
  const env = getServerEnv();
  if (!env.geminiApiKey) {
    throw new AINotConfiguredError();
  }

  trackRequest();

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      env.geminiModel
    )}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": env.geminiApiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: params.systemPrompt }],
        },
        contents: [
          {
            role: "user",
            parts: [{ text: params.userPrompt }],
          },
        ],
        generationConfig: buildGeminiGenerationConfig(
          params.temperature ?? 0.15,
          true,
          env.geminiModel
        ),
      }),
    }
  );

  if (!response.ok) {
    handleGeminiErrorResponse(response.status, await response.text(), "Gemini NLU");
  }

  const json = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const rawText = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  const parsed = JSON.parse(extractJsonFromModelOutput(rawText)) as T;
  usageTracker.lastError = null;
  return { data: parsed, provider: "gemini" };
}

export async function generateTextWithAI(params: {
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
}): Promise<{ text: string; provider: "gemini" }> {
  const env = getServerEnv();
  if (!env.geminiApiKey) {
    throw new AINotConfiguredError();
  }

  trackRequest();

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      env.geminiModel
    )}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": env.geminiApiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: params.systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: params.userPrompt }] }],
        generationConfig: buildGeminiGenerationConfig(
          params.temperature ?? 0.25,
          false,
          env.geminiModel
        ),
      }),
    }
  );

  if (!response.ok) {
    handleGeminiErrorResponse(response.status, await response.text(), "Gemini text");
  }

  const json = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text =
    json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim() ?? "";
  usageTracker.lastError = null;
  return { text, provider: "gemini" };
}
