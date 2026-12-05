// The parse pipeline (docs/SPEC.md "Capture & parsing"): tokens, then rules, then merge. What
// was typed beats the rules (ADR-0010), and rules only fill what is still empty. The model
// stage (M3) slots in after the rules and fills only what is left; this file needs no AI.
import { type ProjectStatus, SYSTEM_TYPES } from "@ngz/contracts";
import type { LocalDate } from "./dates.js";
import { createRules, type RuleContext, type RuleMatch } from "./rules.js";
import { readStatus } from "./status-words.js";
import { createTokenizer, removeUsed, type Token, type TokenContext } from "./tokens.js";

/** What the parser needs to know about the vault: types.yaml, projects, people, ngz.yaml. */
export interface ParseContext extends TokenContext, RuleContext {
  types: readonly {
    key: string;
    letter: string;
    label: string;
    label_ar: string;
    keywords?: readonly string[] | undefined;
    fields?: readonly ("owner" | "due")[] | undefined;
  }[];
}

/** Where a field's value came from: typed as a token, or found by the rules. */
export type FieldSource = "tokens" | "rules";

export interface ParseResult {
  /** The text to save: the input without the used tokens. Rules never cut words. */
  text: string;
  /** Every token, used or not, with its place in the input. */
  tokens: Token[];
  /** What the rules found, with places in `text` (not the input). */
  rules: RuleMatch[];
  project?: string;
  type?: string;
  people: string[];
  /** For types with an `owner` field: the first person mentioned (SPEC). */
  owner?: string;
  tags: string[];
  when?: LocalDate;
  /** `YYYY-MM-DD`. Typed or found, only on types with a `due` field (ADR-0016). */
  due?: string;
  /** On a `!status` line: the status its first words name (M1.7c). */
  status?: ProjectStatus;
  /** Which stage set each field. Fields still empty are left to the model, or to the user. */
  sources: Partial<Record<"project" | "type" | "when" | "due", FieldSource>>;
  /** A project a near miss points to; shown as a suggestion, never applied (ADR-0012 §1). */
  suggestion?: string;
  /** `parse.by` for the saved entry: `rules` if the rules set any field, else `tokens`. */
  by: FieldSource;
}

/** Builds the parser once for a vault; parsing a line then takes well under 20 ms. */
export function createParser(context: ParseContext): (input: string, now?: Date) => ParseResult {
  const tokenize = createTokenizer(context);
  const runRules = createRules(context);
  const fields = new Map(context.types.map((t) => [t.key, new Set(t.fields ?? [])]));

  return (input, now = new Date()) => {
    const typed = tokenize(input, now);
    let { text, tokens } = typed;
    let typedType = typed.type;
    // A system type needs a field the line must give (VAULT_FORMAT §6): `!status` its status,
    // read from the first words; `resolution` what it resolves, which a line cannot say. Without
    // it the token is not used and stays in the text, so the entry saved is always valid.
    const status = typedType === "status" ? readStatus(text) : undefined;
    if (isSystemType(typedType) && status === undefined) {
      tokens = tokens.map((t) => (t.kind === "type" && t.used ? { ...t, used: false } : t));
      text = removeUsed(input, tokens);
      typedType = undefined;
    }
    let found = runRules(text, now);
    const foundType = found.type;
    const type = typedType ?? foundType;
    const allowed = type === undefined ? undefined : fields.get(type);
    let typedDue = typed.due;
    if (typedDue !== undefined && !allowed?.has("due")) {
      // A typed `due:` on a type without a due date, or with no type yet, is not used: it
      // stays in the text, so the saved entry stays valid (ADR-0016). The rules run again
      // so their places match the new text; the type stays the one found the first time.
      tokens = tokens.map((t) => (t.kind === "due" && t.used ? { ...t, used: false } : t));
      text = removeUsed(input, tokens);
      typedDue = undefined;
      found = runRules(text, now);
    }
    const result: ParseResult = {
      text,
      tokens,
      rules: found.matches,
      people: typed.people,
      tags: typed.tags,
      sources: {},
      by: "tokens",
    };
    const set = <K extends "project" | "type" | "when" | "due">(
      key: K,
      fromTokens: ParseResult[K],
      fromRules: ParseResult[K],
    ) => {
      const value = fromTokens ?? fromRules;
      if (value === undefined) return;
      result[key] = value;
      result.sources[key] = fromTokens !== undefined ? "tokens" : "rules";
      if (fromTokens === undefined) result.by = "rules";
    };

    set("project", typed.project, found.project);
    if (result.project === undefined && found.suggestion !== undefined) {
      result.suggestion = found.suggestion;
    }
    set("type", typedType, foundType);
    if (status !== undefined) result.status = status;
    set("when", typed.when, found.when);
    // A due date, typed or after "by", is set only on a type that has one.
    set("due", typedDue, allowed?.has("due") ? found.due : undefined);
    const first = typed.people[0];
    if (allowed?.has("owner") && first !== undefined) result.owner = first;
    return result;
  };
}

function isSystemType(type: string | undefined): boolean {
  return type !== undefined && (SYSTEM_TYPES as readonly string[]).includes(type);
}
