"use client";

import { useState } from "react";
import { doc, serverTimestamp, setDoc } from "firebase/firestore";
import { Check, Crown, Save, Sparkles } from "lucide-react";
import { getFirebaseClientDb } from "@/lib/firebase-client";
import { BUILTIN_PERSONAS } from "@/lib/personas";
import type { PersonaId, UserPlan } from "@/lib/types";

interface PersonaStudioProps {
  uid: string;
  plan: UserPlan;
  initialPersona: PersonaId;
  initialCustomPrompt: string;
  initialAutoSuggest: boolean;
  onUpgrade: () => void;
}

export function PersonaStudio({
  uid,
  plan,
  initialPersona,
  initialCustomPrompt,
  initialAutoSuggest,
  onUpgrade,
}: PersonaStudioProps) {
  const [draftPersona, setDraftPersona] = useState<PersonaId | null>(null);
  const [draftCustomPrompt, setDraftCustomPrompt] = useState<string | null>(null);
  const [draftAutoSuggest, setDraftAutoSuggest] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activePersona = draftPersona ?? initialPersona;
  const customSystemPrompt = draftCustomPrompt ?? initialCustomPrompt;
  const autoSuggest = draftAutoSuggest ?? initialAutoSuggest;

  async function handleSave() {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const db = getFirebaseClientDb();
      await setDoc(
        doc(db, "settings", uid),
        {
          activePersona,
          customSystemPrompt,
          autoSuggest,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setDraftPersona(null);
      setDraftCustomPrompt(null);
      setDraftAutoSuggest(null);
      setSaved(true);
      setTimeout(() => setSaved(false), 2200);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save settings.");
    } finally {
      setSaving(false);
    }
  }

  const personaChoices: { id: PersonaId; label: string; description: string; proOnly?: boolean }[] =
    [
      ...Object.values(BUILTIN_PERSONAS).map((p) => ({
        id: p.id,
        label: p.label,
        description: p.description,
      })),
      {
        id: "custom",
        label: "Custom Prompt",
        description: "Use your own tailored system instructions for every capture.",
        proOnly: true,
      },
    ];

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-white flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-indigo-400" />
            Customization Studio
          </h2>
          <p className="text-sm text-slate-400">
            Changes sync immediately to your floating desktop assistant via Firestore.
          </p>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-400 disabled:opacity-50 transition"
        >
          {saved ? <Check className="h-4 w-4" /> : <Save className="h-4 w-4" />}
          {saving ? "Saving..." : saved ? "Saved" : "Save Settings"}
        </button>
      </div>

      {/* Persona cards */}
      <div className="grid gap-3 sm:grid-cols-2">
        {personaChoices.map((choice) => {
          const selected = activePersona === choice.id;
          const locked = choice.proOnly && plan !== "pro";
          return (
            <button
              key={choice.id}
              type="button"
              onClick={() => {
                if (locked) {
                  onUpgrade();
                  return;
                }
                setDraftPersona(choice.id);
              }}
              className={`text-left rounded-xl border p-4 transition ${
                selected
                  ? "border-indigo-500 bg-indigo-500/10"
                  : "border-slate-800 bg-slate-950/60 hover:border-slate-700"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-white">{choice.label}</span>
                {choice.proOnly && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-400/30 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                    <Crown className="h-2.5 w-2.5" />
                    Pro
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-400 leading-relaxed">{choice.description}</p>
            </button>
          );
        })}
      </div>

      {/* Custom System Prompt */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label htmlFor="custom-prompt" className="text-sm font-medium text-slate-200">
            Custom System Prompt
          </label>
          {plan !== "pro" && (
            <button
              type="button"
              onClick={onUpgrade}
              className="text-xs font-medium text-amber-300 hover:text-amber-200 transition"
            >
              Unlock with Contexta Pro →
            </button>
          )}
        </div>
        <textarea
          id="custom-prompt"
          rows={4}
          disabled={plan !== "pro"}
          value={customSystemPrompt}
          onChange={(e) => setDraftCustomPrompt(e.target.value)}
          placeholder={
            plan === "pro"
              ? "e.g., You are my senior staff engineer and product strategist. Always surface edge cases, pricing levers, and concrete next steps..."
              : "Upgrade to Contexta Pro to define a custom system prompt."
          }
          className="w-full rounded-xl border border-slate-800 bg-slate-950/80 p-3 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 disabled:opacity-50"
        />
      </div>

      {/* Auto-suggest toggle */}
      <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 p-4">
        <div>
          <div className="text-sm font-medium text-white">Auto-Suggest Follow-Up Questions</div>
          <p className="text-xs text-slate-400">
            Show 3 mode-specific prompt chips below each expanded capture.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={autoSuggest}
          onClick={() => setDraftAutoSuggest(!autoSuggest)}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
            autoSuggest ? "bg-indigo-500" : "bg-slate-700"
          }`}
        >
          <span
            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
              autoSuggest ? "translate-x-5" : "translate-x-0"
            }`}
          />
        </button>
      </div>

      {error && <p className="text-xs text-rose-400">{error}</p>}
    </section>
  );
}
