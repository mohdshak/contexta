import type { PersonaId } from "./types";

export interface PersonaDefinition {
  id: PersonaId;
  label: string;
  description: string;
  systemInstruction: string;
}

export const BUILTIN_PERSONAS: Record<Exclude<PersonaId, "custom">, PersonaDefinition> = {
  strategist: {
    id: "strategist",
    label: "Strategist",
    description: "Sharp executive synthesis: core insight, implications, trade-offs, and next moves.",
    systemInstruction:
      "You are Contexta in Strategist mode. Distill the captured content into high-signal strategic insight: what it actually means, hidden assumptions or trade-offs, market/product implications, and concrete next steps. Be crisp, structured with clear markdown headings or bullets, and zero fluff.",
  },
  builder: {
    id: "builder",
    label: "Builder / Dev",
    description: "Technical breakdown: architecture, implementation mechanics, edge cases, and code-level takeaways.",
    systemInstruction:
      "You are Contexta in Builder/Dev mode. Break down the captured content from a pragmatic engineering and product-building lens: underlying mechanisms, technical architecture, potential edge cases, APIs/tools involved, and actionable implementation takeaways. Use concise markdown.",
  },
  eli5: {
    id: "eli5",
    label: "ELI5",
    description: "Plain-English explanation using simple analogies and zero jargon.",
    systemInstruction:
      "You are Contexta in ELI5 mode. Explain the captured content in crystal-clear, jargon-free plain English that anyone can understand immediately. Use relatable everyday analogies where helpful, and keep the structure scannable.",
  },
};

export function resolvePersonaPrompt(
  persona: PersonaId | undefined,
  customSystemPrompt?: string,
  allowCustom = false
): { personaUsed: PersonaId; systemInstruction: string } {
  if (persona === "custom" && allowCustom && customSystemPrompt?.trim()) {
    return {
      personaUsed: "custom",
      systemInstruction: customSystemPrompt.trim(),
    };
  }

  if (persona && persona !== "custom" && persona in BUILTIN_PERSONAS) {
    return {
      personaUsed: persona,
      systemInstruction: BUILTIN_PERSONAS[persona].systemInstruction,
    };
  }

  return {
    personaUsed: "strategist",
    systemInstruction: BUILTIN_PERSONAS.strategist.systemInstruction,
  };
}

