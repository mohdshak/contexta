import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Bookmark,
  Camera,
  Check,
  Copy,
  Crown,
  LayoutGrid,
  Loader2,
  LogIn,
  RotateCcw,
  Send,
  Sparkles,
  Wand2,
  X,
} from "lucide-react";
import { insertTextOrCopy, resolveSuggestedActions } from "../lib/actions";
import { isPaidPlan } from "../lib/billing";
import { MarkdownView } from "./MarkdownView";
import type {
  AnalyzeResult,
  CapturePayload,
  ChatMessageItem,
  PersonaId,
  UserPlan,
} from "../types";

export type AnalyzeUiError = {
  kind: "auth" | "quota" | "url_capture" | "payload" | "generic";
  message: string;
};

interface AiCardProps {
  capture: CapturePayload;
  analysis: AnalyzeResult | null;
  analyzing: boolean;
  analyzeError: AnalyzeUiError | null;
  messages: ChatMessageItem[];
  sendingChat: boolean;
  chatError: string | null;
  persona: PersonaId;
  userPlan: UserPlan;
  autoSuggest: boolean;
  pinned: boolean;
  onChangePersona: (next: PersonaId) => void;
  onTogglePin: () => void;
  onSendQuestion: (q: string, actionLabel?: string) => void;
  onSignIn: () => void;
  onUpgrade: () => void;
  onCaptureRegionFallback: () => void;
  onRetryAnalyze: () => void;
  onClose: () => void;
}

const PERSONAS: { id: PersonaId; label: string }[] = [
  { id: "strategist", label: "Strategist" },
  { id: "builder", label: "Builder/Dev" },
  { id: "eli5", label: "ELI5" },
  { id: "custom", label: "Custom" },
];

const MODE_META: Record<CapturePayload["mode"], { label: string; badgeClass: string }> = {
  text: {
    label: "Selected Text",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
  },
  url: {
    label: "URL Context",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  region: {
    label: "Region Crop",
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
  screen: {
    label: "Full Screen",
    badgeClass: "bg-purple-50 text-purple-700 border-purple-200",
  },
};

export function AiCard({
  capture,
  analysis,
  analyzing,
  analyzeError,
  messages,
  sendingChat,
  chatError,
  persona,
  userPlan,
  autoSuggest,
  pinned,
  onChangePersona,
  onTogglePin,
  onSendQuestion,
  onSignIn,
  onUpgrade,
  onCaptureRegionFallback,
  onRetryAnalyze,
  onClose,
}: AiCardProps) {
  const [copied, setCopied] = useState(false);
  const [insertedId, setInsertedId] = useState<string | null>(null);
  const [insertNotice, setInsertNotice] = useState<string | null>(null);
  const [questionInput, setQuestionInput] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const meta = MODE_META[capture.mode];

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length, sendingChat]);

  const previewSummary =
    capture.mode === "text"
      ? capture.content ?? ""
      : capture.mode === "url"
        ? capture.url ?? ""
        : `${capture.width ?? "?"}×${capture.height ?? "?"} JPEG (${Math.max(
            1,
            Math.round((capture.bytes ?? 0) / 1024)
          )} KB)`;

  async function handleCopy() {
    const latestAssistant = [...messages]
      .reverse()
      .find((m) => m.role === "assistant")?.content;
    const textToCopy =
      latestAssistant ??
      analysis?.expandedContext ??
      capture.content ??
      capture.url ??
      "";
    if (!textToCopy) return;
    await window.contexta.copyText(textToCopy);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  async function handleInsert(text: string, badgeKey: string) {
    setInsertNotice(null);
    const res = await insertTextOrCopy(text);
    if (res.status === "inserted") {
      setInsertedId(badgeKey);
      setTimeout(() => setInsertedId(null), 1600);
    } else if (res.message) {
      setInsertNotice(res.message);
      setTimeout(() => setInsertNotice(null), 3500);
    }
  }

  function submitQuestion(raw: string, actionLabel?: string) {
    const trimmed = raw.trim();
    if (!trimmed || !analysis?.captureId || sendingChat) return;
    setQuestionInput("");
    onSendQuestion(trimmed, actionLabel);
  }

  return (
    <div className="no-drag w-full rounded-2xl border border-slate-200 bg-white/96 backdrop-blur-2xl text-slate-900 shadow-[0_18px_48px_rgba(15,23,42,0.16)] overflow-hidden flex flex-col max-h-[500px]">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5 bg-slate-50/70">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium shrink-0 ${meta.badgeClass}`}
          >
            {meta.label}
          </span>
          <span className="truncate text-[11px] text-slate-500">{previewSummary}</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              const latestAssistant = [...messages]
                .reverse()
                .find((m) => m.role === "assistant")?.content;
              const target =
                latestAssistant ??
                analysis?.expandedContext ??
                capture.content ??
                capture.url ??
                "";
              void handleInsert(target, "header");
            }}
            disabled={!analysis && !capture.content && !capture.url}
            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[10px] font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-40 transition"
            title="Insert output directly into your active app"
          >
            {insertedId === "header" ? (
              <>
                <Check className="h-3 w-3 text-emerald-600" />
                <span>Inserted</span>
              </>
            ) : (
              <>
                <ArrowUpRight className="h-3 w-3" />
                <span>Insert</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => void handleCopy()}
            disabled={!analysis && !capture.content && !capture.url}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-40 transition"
            title="Copy answer"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => void window.contexta.openWorkspace("history")}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 transition"
            title="Open thread in Workspace"
          >
            <LayoutGrid className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onTogglePin}
            disabled={!analysis?.captureId}
            className={`rounded-lg p-1.5 transition disabled:opacity-40 ${
              pinned
                ? "text-amber-600 bg-amber-100"
                : "text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
            }`}
            title="Pin capture"
          >
            <Bookmark className="h-3.5 w-3.5" fill={pinned ? "currentColor" : "none"} />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 transition"
            title="Collapse card"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Persona Switcher */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-2 bg-slate-50/40">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[10px] uppercase tracking-wider text-slate-500 mr-0.5">
            Persona
          </span>
          {PERSONAS.map((item) => {
            const active = item.id === persona;
            const locked = item.id === "custom" && !isPaidPlan(userPlan);
            return (
              <button
                key={item.id}
                type="button"
                disabled={analyzing}
                onClick={() => {
                  if (locked) {
                    onUpgrade();
                    return;
                  }
                  onChangePersona(item.id);
                }}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition disabled:opacity-50 ${
                  active
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200/80 hover:text-slate-900"
                }`}
                title={locked ? "Custom personas unlock on Plus, Pro & Max" : `Switch to ${item.label}`}
              >
                <span>{item.label}</span>
                {locked && <Crown className="h-2.5 w-2.5 text-amber-500" />}
              </button>
            );
          })}
        </div>

        {analysis?.remainingQuota !== undefined && analysis.remainingQuota !== null && (
          <span className="text-[10px] font-medium text-slate-500 shrink-0">
            {analysis.remainingQuota.toLocaleString()} cr left
          </span>
        )}
      </div>

      {/* Body */}
      <div ref={scrollRef} className="contexta-scroll flex-1 overflow-y-auto px-4 py-3 space-y-3 bg-white">
        {capture.previewDataUrl && (
          <div className="rounded-xl border border-slate-200 bg-slate-100 overflow-hidden">
            <img
              src={capture.previewDataUrl}
              alt="Captured preview"
              className="w-full max-h-36 object-contain"
            />
          </div>
        )}

        {analyzing && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-4 flex items-center gap-3 text-xs text-indigo-700">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600 shrink-0" />
            <span>Expanding context with Gemini Flash...</span>
          </div>
        )}

        {!analyzing && analyzeError && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 space-y-2.5">
            <p className="text-xs text-amber-900 leading-relaxed">{analyzeError.message}</p>

            {analyzeError.kind === "auth" && (
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 transition"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign In via Browser
              </button>
            )}

            {analyzeError.kind === "quota" && (
              <button
                type="button"
                onClick={onUpgrade}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 transition"
              >
                <Crown className="h-3.5 w-3.5" />
                View Plans &amp; Add Credits
              </button>
            )}

            {(analyzeError.kind === "url_capture" || analyzeError.kind === "payload") && (
              <button
                type="button"
                onClick={onCaptureRegionFallback}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 transition"
              >
                <Camera className="h-3.5 w-3.5" />
                {analyzeError.kind === "payload"
                  ? "Crop Smaller Region"
                  : "Capture Region Screenshot Instead"}
              </button>
            )}

            {analyzeError.kind === "generic" && (
              <button
                type="button"
                onClick={onRetryAnalyze}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Retry
              </button>
            )}
          </div>
        )}

        {!analyzing && analysis && (
          <>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-indigo-700">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Expanded Context</span>
                </div>
              </div>
              <MarkdownView content={analysis.expandedContext} />
            </div>

            {/* Context-Aware Action Pills */}
            <div className="space-y-1.5">
              <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-slate-500">
                <Wand2 className="h-3 w-3 text-indigo-600" />
                <span>Quick AI Actions</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {resolveSuggestedActions(analysis.suggestedActions).map((action) => (
                  <button
                    key={action.id}
                    type="button"
                    disabled={sendingChat}
                    onClick={() => submitQuestion(action.prompt, action.label)}
                    className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 transition"
                    title={action.prompt}
                  >
                    <Wand2 className="h-2.5 w-2.5 text-indigo-600" />
                    <span>{action.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {insertNotice && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
                {insertNotice}
              </div>
            )}

            {autoSuggest && analysis.suggestedQuestions.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-500">
                  Suggested Questions
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {analysis.suggestedQuestions.map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={sendingChat}
                      onClick={() => submitQuestion(q)}
                      className="text-left rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-50 transition"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.length > 0 && (
              <div className="space-y-2.5 pt-1">
                {messages.map((msg, idx) =>
                  msg.role === "user" ? (
                    <div
                      key={idx}
                      className="ml-auto max-w-[85%] rounded-xl bg-indigo-600 px-3 py-2 text-xs text-white shadow-sm"
                    >
                      {msg.content}
                    </div>
                  ) : (
                    <div
                      key={idx}
                      className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2.5 space-y-2"
                    >
                      <MarkdownView content={msg.content} />
                      <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-slate-200">
                        <button
                          type="button"
                          onClick={() => void window.contexta.copyText(msg.content)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] text-slate-600 hover:bg-slate-100 transition"
                        >
                          <Copy className="h-2.5 w-2.5" />
                          Copy
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleInsert(msg.content, `msg-${idx}`)}
                          className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-700 hover:bg-indigo-100 transition"
                        >
                          {insertedId === `msg-${idx}` ? (
                            <>
                              <Check className="h-2.5 w-2.5 text-emerald-600" />
                              Inserted
                            </>
                          ) : (
                            <>
                              <ArrowUpRight className="h-2.5 w-2.5" />
                              Insert into App
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )
                )}
              </div>
            )}

            {sendingChat && (
              <div className="flex items-center gap-2 text-xs text-slate-500 px-1">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
                <span>Thinking...</span>
              </div>
            )}

            {chatError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] text-rose-700">
                {chatError}
              </div>
            )}
          </>
        )}
      </div>

      {/* Follow-up Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitQuestion(questionInput);
        }}
        className="flex items-center gap-2 border-t border-slate-200 px-3 py-2.5 bg-slate-50/80"
      >
        <input
          type="text"
          value={questionInput}
          disabled={!analysis?.captureId || analyzing || sendingChat}
          onChange={(e) => setQuestionInput(e.target.value)}
          placeholder={
            analysis?.captureId
              ? "Ask a follow-up question..."
              : "Capture content first to start Q&A..."
          }
          className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-500 disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={!questionInput.trim() || !analysis?.captureId || analyzing || sendingChat}
          className="rounded-xl bg-indigo-600 p-2 text-white hover:bg-indigo-500 disabled:opacity-40 transition"
          aria-label="Send follow-up question"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </div>
  );
}
