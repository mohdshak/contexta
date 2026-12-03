export type CaptureMode = "text" | "url" | "region" | "screen";

export type PersonaId = "strategist" | "builder" | "eli5" | "custom";

export type UserPlan = "free" | "pro";

export interface UserDoc {
  email: string;
  plan: UserPlan;
  stripeCustomerId?: string | null;
  freeCapturesUsedToday: number;
  lastResetDate: string; // YYYY-MM-DD (UTC)
  createdAt: unknown;
}

export interface SettingsDoc {
  activePersona: PersonaId;
  customSystemPrompt: string;
  autoSuggest: boolean;
  updatedAt: unknown;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  createdAt: unknown;
}

export interface CaptureDoc {
  userId: string;
  mode: CaptureMode;
  sourcePreview: string;
  personaUsed: PersonaId;
  expandedContext: string;
  suggestedQuestions: [string, string, string];
  messages: ChatMessage[];
  pinned: boolean;
  createdAt: unknown;
}

export interface AnalyzeRequestBody {
  mode: CaptureMode;
  content?: string;
  url?: string;
  imageBase64?: string;
  persona?: PersonaId;
}

export interface AnalyzeResponseBody {
  captureId: string;
  expandedContext: string;
  suggestedQuestions: string[];
  remainingQuota: number | null; // null when plan === "pro" (unlimited)
}

export interface ChatRequestBody {
  captureId: string;
  question: string;
}

export interface ChatResponseBody {
  answer: string;
}

