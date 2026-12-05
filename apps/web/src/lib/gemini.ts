import { GoogleGenAI, Type, UrlRetrievalStatus } from "@google/genai";
import type { CaptureMode, ChatMessage, SuggestedActionItem } from "./types";

const PRIMARY_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const FALLBACK_MODELS = [PRIMARY_MODEL, "gemini-3.5-flash", "gemini-3.8-flash"].filter(
  (m, idx, arr) => arr.indexOf(m) === idx
);

async function generateWithFallback(
  ai: GoogleGenAI,
  request: Omit<Parameters<GoogleGenAI["models"]["generateContent"]>[0], "model">,
  preferredModels?: string[]
) {
  const models = (preferredModels && preferredModels.length > 0 ? preferredModels : FALLBACK_MODELS).filter(
    (m, idx, arr) => Boolean(m) && arr.indexOf(m) === idx
  );
  let lastError: unknown;
  for (const model of models) {
    try {
      return await ai.models.generateContent({
        model,
        ...request,
      });
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = msg.includes("503") || msg.includes("UNAVAILABLE") || msg.includes("429");
      if (!isTransient) {
        throw err;
      }
    }
  }
  throw lastError;
}

export class UrlRequiresCaptureError extends Error {
  constructor(message = "URL cannot be retrieved directly and requires screen capture.") {
    super(message);
    this.name = "UrlRequiresCaptureError";
  }
}

export class InvalidInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidInputError";
  }
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured.");
  }
  return new GoogleGenAI({ apiKey });
}

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
  "::1",
  "[::1]",
  "mail.google.com",
  "docs.google.com",
  "sheets.google.com",
  "slides.google.com",
  "drive.google.com",
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
]);

function isPrivateOrBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (BLOCKED_HOSTNAMES.has(lower) || lower.endsWith(".local") || lower.endsWith(".internal")) {
    return true;
  }

  // Private IPv4 ranges: 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 169.254.0.0/16
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 169 && b === 254) return true;
  }

  return false;
}

export function validatePublicUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new InvalidInputError("Invalid URL format.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new UrlRequiresCaptureError("Only http and https URLs are supported.");
  }

  if (isPrivateOrBlockedHostname(parsed.hostname)) {
    throw new UrlRequiresCaptureError(
      "Local, authenticated, or video URLs cannot be fetched directly."
    );
  }

  return parsed;
}

export interface AnalyzeOutput {
  expandedContext: string;
  suggestedQuestions: [string, string, string];
  suggestedActions: SuggestedActionItem[];
}

const DEFAULT_ACTIONS: SuggestedActionItem[] = [
  {
    id: "tldr",
    label: "2-Line TL;DR",
    prompt: "Summarize this into 2 crisp bullet points for quick scanning.",
    insertable: false,
  },
  {
    id: "tasks",
    label: "Action Checklist",
    prompt: "Extract concrete action items as a clean Markdown task checklist (- [ ] ...).",
    insertable: true,
  },
  {
    id: "reply",
    label: "Draft Reply",
    prompt:
      "Draft a clear, concise reply based on this content. Return ONLY the ready-to-paste reply without preamble.",
    insertable: true,
  },
];

function normalizeSuggestedActions(raw: unknown): SuggestedActionItem[] {
  if (!Array.isArray(raw)) return DEFAULT_ACTIONS;
  const cleaned: SuggestedActionItem[] = [];
  for (let i = 0; i < raw.length && cleaned.length < 4; i++) {
    const item = raw[i];
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const label = typeof rec.label === "string" ? rec.label.trim() : "";
    const prompt = typeof rec.prompt === "string" ? rec.prompt.trim() : "";
    if (!label || !prompt) continue;
    const id =
      typeof rec.id === "string" && rec.id.trim()
        ? rec.id.trim()
        : `action-${cleaned.length + 1}`;
    cleaned.push({
      id,
      label: label.slice(0, 32),
      prompt,
      insertable: Boolean(rec.insertable),
    });
  }
  return cleaned.length > 0 ? cleaned : DEFAULT_ACTIONS;
}

function normalizeAnalyzeOutput(parsed: unknown): AnalyzeOutput {
  const fallbackQuestions: [string, string, string] = [
    "What are the key takeaways here?",
    "What hidden assumptions or risks should I notice?",
    "What should I do next based on this?",
  ];

  if (!parsed || typeof parsed !== "object") {
    throw new Error("Gemini returned an empty or non-object response.");
  }

  const record = parsed as Record<string, unknown>;
  const expandedContext =
    typeof record.expandedContext === "string" ? record.expandedContext.trim() : "";

  if (!expandedContext) {
    throw new Error("Gemini returned an empty expandedContext.");
  }

  const rawQuestions = Array.isArray(record.suggestedQuestions)
    ? record.suggestedQuestions
        .filter((q): q is string => typeof q === "string" && q.trim().length > 0)
        .map((q) => q.trim())
    : [];

  const suggestedQuestions: [string, string, string] = [
    rawQuestions[0] ?? fallbackQuestions[0],
    rawQuestions[1] ?? fallbackQuestions[1],
    rawQuestions[2] ?? fallbackQuestions[2],
  ];

  const suggestedActions = normalizeSuggestedActions(record.suggestedActions);

  return { expandedContext, suggestedQuestions, suggestedActions };
}

function parseJsonWithFenceFallback(text: string): AnalyzeOutput {
  const trimmed = text.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    return normalizeAnalyzeOutput(JSON.parse(unfenced));
  } catch {
    const startIdx = unfenced.indexOf("{");
    const endIdx = unfenced.lastIndexOf("}");
    if (startIdx !== -1 && endIdx > startIdx) {
      try {
        return normalizeAnalyzeOutput(JSON.parse(unfenced.slice(startIdx, endIdx + 1)));
      } catch {
        // Fall through to structured fallback if model returned prose.
      }
    }
    return normalizeAnalyzeOutput({
      expandedContext: trimmed,
      suggestedQuestions: [],
    });
  }
}

function parseBase64Image(input: string): { mimeType: string; data: string } {
  const trimmed = input.trim();
  const dataUrlMatch = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(trimmed);
  if (dataUrlMatch) {
    return {
      mimeType: dataUrlMatch[1]!,
      data: dataUrlMatch[2]!,
    };
  }
  return {
    mimeType: "image/jpeg",
    data: trimmed,
  };
}

export async function analyzeCapture(params: {
  mode: CaptureMode;
  content?: string;
  url?: string;
  imageBase64?: string;
  personaInstruction: string;
  preferredModels?: string[];
}): Promise<AnalyzeOutput> {
  const ai = getGeminiClient();
  const { mode, content, url, imageBase64, personaInstruction, preferredModels } = params;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      expandedContext: {
        type: Type.STRING,
        description: "Detailed, well-structured Markdown breakdown of the captured content.",
      },
      suggestedQuestions: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: "Exactly 3 concise, high-value follow-up questions tailored to this capture.",
      },
      suggestedActions: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            label: {
              type: Type.STRING,
              description:
                "Short 2-3 word action chip label tailored to content (e.g. Draft Reply, Write Fix, Extract Text, Extract Table, Translate, Key Tasks, TL;DR).",
            },
            prompt: {
              type: Type.STRING,
              description:
                "Exact instruction for Gemini to execute this action. If insertable is true, instruct Gemini to return ONLY ready-to-paste text/code with no preamble.",
            },
            insertable: {
              type: Type.BOOLEAN,
              description:
                "True when output can be pasted straight back into the user's app (replies, code fixes, translations, extracted plain text).",
            },
          },
          required: ["id", "label", "prompt", "insertable"],
        },
        description: "2 to 4 context-aware post-analysis action chips tailored to what was captured.",
      },
    },
    required: ["expandedContext", "suggestedQuestions", "suggestedActions"],
  };

  if (mode === "url") {
    if (!url?.trim()) {
      throw new InvalidInputError("URL is required for url mode.");
    }
    const parsedUrl = validatePublicUrl(url);

    const response = await generateWithFallback(
      ai,
      {
        contents: [
          `Analyze the web page or PDF at this URL: ${parsedUrl.toString()}`,
          "Return ONLY valid JSON matching this exact shape (no markdown fences):",
          '{"expandedContext": "<markdown explanation>", "suggestedQuestions": ["<q1>", "<q2>", "<q3>"], "suggestedActions": [{"id": "tldr", "label": "<2-3 word label>", "prompt": "<action instruction>", "insertable": false}]}',
        ].join("\n\n"),
        config: {
          systemInstruction: `${personaInstruction} Use the url_context tool to inspect the provided URL. If the URL is behind a login wall, paywall, or cannot be read, respond briefly explaining retrieval failed.`,
          tools: [{ urlContext: {} }],
        },
      },
      preferredModels
    );

    const candidate = response.candidates?.[0];
    const urlMetaList = candidate?.urlContextMetadata?.urlMetadata ?? [];
    const hasFailedRetrieval = urlMetaList.some(
      (meta) =>
        meta.urlRetrievalStatus === UrlRetrievalStatus.URL_RETRIEVAL_STATUS_ERROR ||
        meta.urlRetrievalStatus === UrlRetrievalStatus.URL_RETRIEVAL_STATUS_PAYWALL ||
        meta.urlRetrievalStatus === UrlRetrievalStatus.URL_RETRIEVAL_STATUS_UNSAFE
    );
    const hasSuccess = urlMetaList.some(
      (meta) => meta.urlRetrievalStatus === UrlRetrievalStatus.URL_RETRIEVAL_STATUS_SUCCESS
    );

    const text = response.text?.trim() ?? "";
    if (hasFailedRetrieval || (!hasSuccess && urlMetaList.length > 0) || !text) {
      throw new UrlRequiresCaptureError(
        "The page could not be retrieved publicly and requires a region capture."
      );
    }

    return parseJsonWithFenceFallback(text);
  }

  if (mode === "text") {
    if (!content?.trim()) {
      throw new InvalidInputError("Text content is required for text mode.");
    }

    const response = await generateWithFallback(
      ai,
      {
        contents: [
          "Analyze and expand the meaning of the following captured text snippet:",
          "---",
          content.trim(),
          "---",
          "Provide a clear Markdown breakdown in `expandedContext`, 3 tailored `suggestedQuestions`, and 2 to 4 content-aware `suggestedActions` (for example Draft Reply, Write Fix, Translate, Extract Tasks, or TL;DR).",
        ].join("\n"),
        config: {
          systemInstruction: personaInstruction,
          responseMimeType: "application/json",
          responseSchema,
        },
      },
      preferredModels
    );

    return parseJsonWithFenceFallback(response.text ?? "");
  }

  if (mode === "region" || mode === "screen") {
    if (!imageBase64?.trim()) {
      throw new InvalidInputError(`imageBase64 is required for ${mode} mode.`);
    }

    const { mimeType, data } = parseBase64Image(imageBase64);
    const scopeLabel =
      mode === "region"
        ? "cropped screen region / UI screenshot"
        : "full window or display screenshot";

    const response = await generateWithFallback(
      ai,
      {
        contents: [
          {
            inlineData: {
              mimeType,
              data,
            },
          },
          `Analyze this ${scopeLabel}. Identify what is shown (text, UI, charts, code, pricing, or errors), explain the underlying context in structured Markdown in \`expandedContext\`, propose 3 sharp \`suggestedQuestions\`, and generate 2 to 4 tailored \`suggestedActions\` (such as Extract Text, Extract Table, Write Fix, Draft Reply, or TL;DR).`,
        ],
        config: {
          systemInstruction: personaInstruction,
          responseMimeType: "application/json",
          responseSchema,
        },
      },
      preferredModels
    );

    return parseJsonWithFenceFallback(response.text ?? "");
  }

  throw new InvalidInputError(`Unsupported capture mode: ${String(mode)}`);
}

export async function generateFollowUpReply(params: {
  mode: CaptureMode;
  sourcePreview: string;
  expandedContext: string;
  history: ChatMessage[];
  question: string;
  personaInstruction: string;
  preferredModels?: string[];
}): Promise<string> {
  const ai = getGeminiClient();
  const {
    mode,
    sourcePreview,
    expandedContext,
    history,
    question,
    personaInstruction,
    preferredModels,
  } = params;

  const transcript = history
    .slice(-12)
    .map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.content}`)
    .join("\n\n");

  const promptParts = [
    `Original Capture Mode: ${mode}`,
    `Source Preview: ${sourcePreview}`,
    `Initial Expanded Analysis:\n${expandedContext}`,
  ];

  if (transcript) {
    promptParts.push(`Conversation So Far:\n${transcript}`);
  }

  promptParts.push(`Follow-Up Question:\n${question.trim()}`);

  const response = await generateWithFallback(
    ai,
    {
      contents: promptParts.join("\n\n---\n\n"),
      config: {
        systemInstruction: `${personaInstruction} Answer the user's follow-up question directly and concisely in Markdown based on the captured context and thread.`,
      },
    },
    preferredModels
  );

  const answer = response.text?.trim();
  if (!answer) {
    throw new Error("Gemini returned an empty follow-up answer.");
  }

  return answer;
}

