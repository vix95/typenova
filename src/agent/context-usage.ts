/** What takes up the context of a session: the rules, the skills, the instructions, the tools, the conversation, the room left and the room kept for summing up. Pure: no DOM. */

export type ContextPartName = "rules" | "skills" | "instructions" | "tools" | "conversation" | "free" | "reserve";
export interface ContextPart { name: ContextPartName; tokens: number }

/** About as many characters as the models of the service take for one token in a mixed text of prose and code. */
const CHARS_PER_TOKEN = 3.5;
export const estimateTokens = (text: string): number => Math.ceil(text.length / CHARS_PER_TOKEN);

const SKILLS = "\n\n# Skills\n", INSTRUCTIONS = "\n\n# Instructions of the person and of the project\n", FOLDERS = "\n\n# Instructions of folders of the project\n";

/** The rules of a session in their parts (see `systemPrompt`): the rules of the program, the list of skills, and the instructions of the person, the project and its folders. */
export function systemParts(system: string): { rules: string; skills: string; instructions: string } {
  const skillsAt = system.indexOf(SKILLS), instructionsAt = system.indexOf(INSTRUCTIONS), foldersAt = system.lastIndexOf(FOLDERS);
  const starts = [skillsAt, instructionsAt, foldersAt].filter(at => at >= 0);
  const rulesEnd = starts.length ? Math.min(...starts) : system.length;
  const instructionsStart = [instructionsAt, foldersAt].filter(at => at >= 0);
  const skillsEnd = instructionsStart.length ? Math.min(...instructionsStart) : system.length;
  return {
    rules: system.slice(0, rulesEnd),
    skills: skillsAt >= 0 ? system.slice(skillsAt, skillsEnd) : "",
    instructions: instructionsStart.length ? system.slice(Math.min(...instructionsStart)) : "",
  };
}

export interface ContextInput {
  system: string;
  /** The definitions of the tools, as they are sent. */
  tools: readonly unknown[];
  /** Tokens in the conversation now, as the service counted them with the last answer; 0 before the first one. */
  used: number;
  size: number;
  /** Where the conversation is summed up by itself. */
  compactAt: number;
}

/** The parts in their order. The total comes from the service, the parts of the rules and the tools are estimated, the conversation is what is left of the total. */
export function contextParts(input: ContextInput): ContextPart[] {
  const parts = systemParts(input.system);
  const fixed: ContextPart[] = [
    { name: "rules", tokens: estimateTokens(parts.rules) },
    { name: "skills", tokens: estimateTokens(parts.skills) },
    { name: "instructions", tokens: estimateTokens(parts.instructions) },
    { name: "tools", tokens: input.tools.length ? estimateTokens(JSON.stringify(input.tools)) : 0 },
  ];
  const known = fixed.reduce((sum, part) => sum + part.tokens, 0), taken = Math.max(input.used, known), limit = Math.min(input.compactAt, input.size);
  return [
    ...fixed,
    { name: "conversation", tokens: Math.max(0, input.used - known) },
    { name: "free", tokens: Math.max(0, limit - taken) },
    { name: "reserve", tokens: Math.max(0, input.size - Math.max(limit, taken)) },
  ];
}
