import type { SuggestedActionItem } from "../types";

export const FALLBACK_SUGGESTED_ACTIONS: SuggestedActionItem[] = [
  {
    id: "tldr",
    label: "2-Line TL;DR",
    prompt: "Summarize this into 2 crisp bullet points for quick scanning.",
    insertable: false,
  },
  {
    id: "tasks",
    label: "Action Checklist",
    prompt:
      "Extract concrete action items as a clean Markdown task checklist (- [ ] ...).",
    insertable: true,
  },
  {
    id: "reply",
    label: "Draft Reply",
    prompt:
      "Draft a clear, concise reply based on this content. Return ONLY the ready-to-paste reply without extra commentary.",
    insertable: true,
  },
];

export function resolveSuggestedActions(
  actions?: SuggestedActionItem[]
): SuggestedActionItem[] {
  return actions && actions.length > 0 ? actions : FALLBACK_SUGGESTED_ACTIONS;
}

export async function insertTextOrCopy(text: string): Promise<{
  status: "inserted" | "copied" | "error";
  message?: string;
}> {
  const trimmed = text.trim();
  if (!trimmed) return { status: "error", message: "Nothing to insert." };

  if (typeof window.contexta.insertText === "function") {
    const res = await window.contexta.insertText(trimmed);
    if (res.ok) {
      return { status: "inserted" };
    }
    if (res.fallbackCopied) {
      return {
        status: "copied",
        message: res.error || "Copied to clipboard.",
      };
    }
    return { status: "error", message: res.error || "Insert failed." };
  }

  await window.contexta.copyText(trimmed);
  return {
    status: "copied",
    message: "Copied to clipboard — update Contexta app to enable direct auto-paste.",
  };
}

