import { useState } from "react";
import { Bookmark, Check, Copy, Send, Sparkles, X } from "lucide-react";
import type { CapturePayload, PersonaId } from "../types";

interface AiCardProps {
  capture: CapturePayload;
  persona: PersonaId;
  pinned: boolean;
  onChangePersona: (next: PersonaId) => void;
  onTogglePin: () => void;
  onClose: () => void;
}

const PERSONAS: { id: PersonaId; label: string }[] = [
  { id: "strategist", label: "Strategist" },
  { id: "builder", label: "Builder/Dev" },
  { id: "eli5", label: "ELI5" },
  { id: "custom", label: "Custom" },
];

const MODE_META: Record<
  CapturePayload["mode"],
  { label: string; badgeClass: string; questions: [string, string, string] }
> = {
  text: {
    label: "Selected Text",
    badgeClass: "bg-sky-500/15 text-sky-300 border-sky-400/30",
    questions: [
      "Summarize the core argument in 3 bullets",
      "What assumptions or risks are implied here?",
      "Turn this into concrete action items",
    ],
  },
  url: {
    label: "URL Context",
    badgeClass: "bg-emerald-500/15 text-emerald-300 border-emerald-400/30",
    questions: [
      "What is this page's main value proposition?",
      "Extract key specs, pricing, or constraints",
      "How does this compare to common alternatives?",
    ],
  },
  region: {
    label: "Region Crop",
    badgeClass: "bg-indigo-500/15 text-indigo-300 border-indigo-400/30",
    questions: [
      "Break down what is shown in this region",
      "Spot any edge cases, hidden fees, or issues",
      "What should I do next based on this UI?",
    ],
  },
  screen: {
    label: "Full Screen",
    badgeClass: "bg-purple-500/15 text-purple-300 border-purple-400/30",
    questions: [
      "What is the highest-priority item on screen?",
      "Explain the context across these panels",
      "Suggest the next step in this workflow",
    ],
  },
};

export function AiCard({
  capture,
  persona,
  pinned,
  onChangePersona,
  onTogglePin,
  onClose,
}: AiCardProps) {
  const [copied, setCopied] = useState(false);
  const [questionInput, setQuestionInput] = useState("");
  const [localMessages, setLocalMessages] = useState<string[]>([]);

  const meta = MODE_META[capture.mode];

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
    const textToCopy =
      capture.content ?? capture.url ?? `[Contexta ${meta.label}: ${previewSummary}]`;
    await window.contexta.copyText(textToCopy);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  function handleAsk(question: string) {
    const trimmed = question.trim();
    if (!trimmed) return;
    setLocalMessages((prev) => [...prev, trimmed]);
    setQuestionInput("");
  }

  return (
    <div className="no-drag w-full rounded-2xl border border-white/15 bg-slate-950/88 backdrop-blur-2xl text-slate-100 shadow-2xl overflow-hidden flex flex-col max-h-[490px]">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${meta.badgeClass}`}
          >
            {meta.label}
          </span>
          <span className="truncate text-[11px] text-slate-400">{previewSummary}</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white transition"
            title="Copy answer"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={onTogglePin}
            className={`rounded-lg p-1.5 transition ${
              pinned
                ? "text-amber-400 bg-amber-400/10"
                : "text-slate-400 hover:bg-white/10 hover:text-white"
            }`}
            title="Pin capture"
          >
            <Bookmark className="h-3.5 w-3.5" fill={pinned ? "currentColor" : "none"} />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white transition"
            title="Collapse card"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Persona Switcher */}
      <div className="flex items-center gap-1.5 border-b border-white/10 px-4 py-2 bg-white/[0.02]">
        <span className="text-[10px] uppercase tracking-wider text-slate-500 mr-1">Persona</span>
        {PERSONAS.map((item) => {
          const active = item.id === persona;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangePersona(item.id)}
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                active
                  ? "bg-indigo-500 text-white shadow-sm"
                  : "bg-white/5 text-slate-300 hover:bg-white/10"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Body */}
      <div className="contexta-scroll flex-1 overflow-y-auto px-4 py-3 space-y-3">
        {capture.previewDataUrl && (
          <div className="rounded-xl border border-white/10 bg-black/40 overflow-hidden">
            <img
              src={capture.previewDataUrl}
              alt="Captured preview"
              className="w-full max-h-40 object-contain"
            />
          </div>
        )}

        {(capture.content || capture.url) && (
          <div className="rounded-xl border border-white/10 bg-white/5 p-2.5 text-xs text-slate-200 max-h-28 overflow-y-auto contexta-scroll whitespace-pre-wrap break-words">
            {capture.content ?? capture.url}
          </div>
        )}

        <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/10 p-3 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-medium text-indigo-300">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Capture Ready — {PERSONAS.find((p) => p.id === persona)?.label} Persona</span>
          </div>
          <p className="text-xs leading-relaxed text-slate-300">
            Local capture and compression succeeded. Phase 3 will connect this card to{" "}
            <code className="text-indigo-200">/api/analyze</code> &amp;{" "}
            <code className="text-indigo-200">/api/chat</code> with live Firebase auth.
          </p>
        </div>

        {/* Suggested Questions */}
        <div className="space-y-1.5">
          <div className="text-[10px] uppercase tracking-wider text-slate-500">
            Suggested Questions
          </div>
          <div className="flex flex-wrap gap-1.5">
            {meta.questions.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => handleAsk(q)}
                className="text-left rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] text-slate-200 hover:border-indigo-400/50 hover:bg-indigo-500/10 transition"
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        {localMessages.length > 0 && (
          <div className="space-y-2 pt-1">
            {localMessages.map((msg, idx) => (
              <div key={idx} className="space-y-1.5">
                <div className="ml-auto max-w-[85%] rounded-xl bg-indigo-500/25 border border-indigo-400/30 px-3 py-1.5 text-xs text-white">
                  {msg}
                </div>
                <div className="rounded-xl bg-white/5 border border-white/10 px-3 py-2 text-xs text-slate-300">
                  Queued for live follow-up thread once Phase 3 connects{" "}
                  <code className="text-indigo-300">/api/chat</code>.
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Follow-up Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleAsk(questionInput);
        }}
        className="flex items-center gap-2 border-t border-white/10 px-3 py-2.5 bg-black/25"
      >
        <input
          type="text"
          value={questionInput}
          onChange={(e) => setQuestionInput(e.target.value)}
          placeholder="Ask a follow-up question..."
          className="flex-1 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-400"
        />
        <button
          type="submit"
          disabled={!questionInput.trim()}
          className="rounded-xl bg-indigo-500 p-2 text-white hover:bg-indigo-400 disabled:opacity-40 transition"
          aria-label="Send follow-up question"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </div>
  );
}
