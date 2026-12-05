export type CaptureMode = "text" | "url" | "region" | "screen";

export type PersonaId = "strategist" | "builder" | "eli5" | "custom";

export type UserPlan = "free" | "plus" | "pro" | "max";

export interface UserDoc {
  email: string;
  plan: UserPlan;
  subscriptionCreditsRemaining: number;
  topupCreditsRemaining: number;
  creditResetCycle: string; // YYYY-MM (UTC)
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  subscriptionStatus?: string | null;
  currentPeriodEnd?: string | null;
  cancelAtPeriodEnd?: boolean;
  lastCreditedInvoiceId?: string | null;
  freeCapturesUsedToday: number;
  lastResetDate: string; // YYYY-MM-DD (UTC)
  createdAt: unknown;
}

export interface CreditLedgerEntry {
  userId: string;
  type: "grant" | "spend" | "refill" | "topup" | "admin_adjust";
  amount: number;
  bucket: "subscription" | "topup" | "mixed";
  reason: string;
  planAfter: UserPlan;
  subscriptionAfter: number;
  topupAfter: number;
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

export interface SuggestedActionItem {
  id: string;
  label: string;
  prompt: string;
  insertable?: boolean;
}

export interface CaptureDoc {
  userId: string;
  mode: CaptureMode;
  sourcePreview: string;
  sourceContent?: string;
  personaUsed: PersonaId;
  expandedContext: string;
  suggestedQuestions: [string, string, string];
  suggestedActions?: SuggestedActionItem[];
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
  suggestedActions: SuggestedActionItem[];
  remainingQuota: number | null; // null when plan === "pro" (unlimited)
}

export interface ChatRequestBody {
  captureId: string;
  question: string;
  actionLabel?: string;
}

export interface ChatResponseBody {
  answer: string;
}

