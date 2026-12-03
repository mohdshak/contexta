"use client";

import { useState } from "react";
import { Bookmark, Check, Copy, Loader2, Send, Trash2 } from "lucide-react";
import { MarkdownView } from "@/components/MarkdownView";
import { getFirebaseClientAuth } from "@/lib/firebase-client";
import type { CaptureMode, PersonaId } from "@/lib/types";

export interface DashboardCaptureItem {
  id: string;
  mode: CaptureMode;
  sourcePreview: string;
  personaUsed: PersonaId;
  expandedContext: string;
  suggestedQuestions: string[];
  messages: { role: "user" | "assistant"; content: string }[];
  pinned: boolean;
  createdAtMs: number;
}

interface CaptureDetailProps {
  capture: DashboardCaptureItem;
  onTogglePin: (capture: DashboardCaptureItem) => void;
  onDelete: (captureId: string) => void;
}

export function CaptureDetail({ capture, onTogglePin, onDelete }: CaptureDetailProps) {
  const [question, setQuestion] = useState("");
  const [sending, setSending] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCopy() {
    const latestAssistant = [...capture.messages]
      .reverse()
      .find((m) => m.role === "assistant")?.content;
    await navigator.clipboard.writeText(latestAssistant ?? capture.expandedContext);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  async function handleSend(rawQuestion: string) {
    const trimmed = rawQuestion.trim();
    if (!trimmed || sending) return;
    setError(null);
    setSending(true);
    setQuestion("");

    try {
      const token = await getFirebaseClientAuth().currentUser?.getIdToken();
      if (!token) {
        throw new Error("Sign in required.");
      }

      const res = await fetch("/api/chat", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          captureId: capture.id,
          question: trimmed,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) {
        throw new Error(data.message || data.error || "Failed to send follow-up.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send follow-up.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/60 flex flex-col h-full min-h-[540px] max-h-[760px] overflow-hidden">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-slate-800 p-4">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-medium uppercase text-indigo-300">
              {capture.mode}
            </span>
            <span className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-0.5 text-[11px] text-slate-300">
              {capture.personaUsed}
            </span>
            <span className="text-xs text-slate-500">
              {capture.createdAtMs ? new Date(capture.createdAtMs).toLocaleString() : "Just now"}
            </span>
          </div>
          <p className="text-sm font-medium text-white break-words">{capture.sourcePreview}</p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white transition"
            title="Copy answer"
          >
            {copied ? (
              <Check className="h-4 w-4 text-emerald-400" />
            ) : (
              <Copy className="h-4 w-4" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onTogglePin(capture)}
            className={`rounded-lg p-2 transition ${
              capture.pinned
                ? "text-amber-400 bg-amber-400/10"
                : "text-slate-400 hover:bg-slate-800 hover:text-white"
            }`}
            title={capture.pinned ? "Unpin" : "Pin capture"}
          >
            <Bookmark className="h-4 w-4" fill={capture.pinned ? "currentColor" : "none"} />
          </button>
          <button
            type="button"
            onClick={() => onDelete(capture.id)}
            className="rounded-lg p-2 text-slate-400 hover:bg-rose-500/10 hover:text-rose-400 transition"
            title="Delete capture"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
          <MarkdownView content={capture.expandedContext} />
        </div>

        {capture.suggestedQuestions.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs font-medium uppercase tracking-wider text-slate-500">
              Suggested Questions
            </div>
            <div className="flex flex-wrap gap-2">
              {capture.suggestedQuestions.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={sending}
                  onClick={() => void handleSend(q)}
                  className="text-left rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-1.5 text-xs text-slate-300 hover:border-indigo-500/50 hover:text-white disabled:opacity-50 transition"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}

        {capture.messages.length > 0 && (
          <div className="space-y-3 pt-2 border-t border-slate-800">
            <div className="text-xs font-medium uppercase tracking-wider text-slate-500">
              Follow-Up Thread
            </div>
            {capture.messages.map((msg, idx) =>
              msg.role === "user" ? (
                <div
                  key={idx}
                  className="ml-auto max-w-[85%] rounded-2xl border border-indigo-500/30 bg-indigo-500/15 px-4 py-2.5 text-sm text-white"
                >
                  {msg.content}
                </div>
              ) : (
                <div
                  key={idx}
                  className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4"
                >
                  <MarkdownView content={msg.content} />
                </div>
              )
            )}
          </div>
        )}

        {sending && (
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
            <span>Generating follow-up answer...</span>
          </div>
        )}

        {error && <p className="text-xs text-rose-400">{error}</p>}
      </div>

      {/* Follow-up Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSend(question);
        }}
        className="flex items-center gap-2 border-t border-slate-800 p-3.5 bg-slate-950/70"
      >
        <input
          type="text"
          value={question}
          disabled={sending}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Continue asking about this capture..."
          className="flex-1 rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
        />
        <button
          type="submit"
          disabled={!question.trim() || sending}
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-400 disabled:opacity-40 transition"
        >
          <Send className="h-4 w-4" />
          Ask
        </button>
      </form>
    </div>
  );
}

