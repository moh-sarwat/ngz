// The parse pipeline (docs/SPEC.md "Capture & parsing"): tokens, then rules, then merge. What
// was typed beats the rules (ADR-0010), and rules only fill what is still empty. The model
// stage (M3) slots in after the rules and fills only what is left; this file needs no AI.
import type { LocalDate } from "./dates.js";
import { createRules, type RuleContext, type RuleMatch } from "./rules.js";
import { createTokenizer, type Token, type TokenContext } from "./tokens.js";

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
  /** `YYYY-MM-DD`. From the rules only on types with a `due` field. */
  due?: string;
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
    const found = runRules(typed.text, now);
    const result: ParseResult = {
      text: typed.text,
      tokens: typed.tokens,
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
    set("type", typed.type, found.type);
    set("when", typed.when, found.when);
    const allowed = result.type === undefined ? undefined : fields.get(result.type);
    // A date after "by" is a deadline only on a type that has one; a typed `due:` always counts.
    set("due", typed.due, allowed?.has("due") ? found.due : undefined);
    const first = typed.people[0];
    if (allowed?.has("owner") && first !== undefined) result.owner = first;
    return result;
  };
}
