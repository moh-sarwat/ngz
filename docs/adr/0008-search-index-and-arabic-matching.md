# ADR-0008: Search index and how words match

- Status: accepted (Mohamed, M0.4)
- Date: 2026-12-03

## Context

M0.4 builds `.ngz/index.sqlite` (better-sqlite3 + FTS5). The spec says search folds Arabic
spelling at index and query time, but not how a typed word should match a word in the text.
Arabic joins the article and short prepositions to the word: "الدفع" (the payment),
"والدفع", "بالدفع". With plain word matching, searching "دفع" finds none of them.

## Decision

1. **Words match from their start.** Every word typed must match the start of a word in the
   text: "pay" finds "payment", "ment" does not. All words are required.
2. **The Arabic article is stripped as well.** Each Arabic word that starts with ال، وال،
   فال، بال، كال or لل (and has at least two letters after it) is indexed a second time
   without it, so "دفع" finds "الدفع" and "والدفع". Nothing is stripped from the query.
3. **Folding, same on both sides:** alef forms (أ إ آ ٱ → ا), taa marbuta (ة → ه), alef
   maqsura (ى → ي), diacritics, tatweel, Arabic-Indic digits (٢٠٢٦ → 2026) and case.
   Latin accents are folded by the FTS5 `unicode61` tokenizer (`café` = `cafe`).
4. **Query text is never FTS syntax.** Each typed word is quoted, so `OR`, `NEAR(`, `*` and
   `"` are searched as text and can't cause an error.
5. **Rows are keyed by file path, not id**, so two files sharing an id are both indexed
   (ADR-0007). A file NGZ can't parse is still searchable as raw text, marked `unparsed`
   (`VAULT_FORMAT.md` §10).
6. **The index rebuilds itself.** Its schema version is in SQLite's `user_version`. If it
   differs from the app's, or the file is damaged, `.ngz/index.sqlite` is deleted and
   recreated empty, then filled by a reindex. Vault files are never touched.

## Alternatives rejected

- **Match any part of a word (FTS5 trigram):** "ment" would find "payment", but searches
  under three characters need a slow fallback, the index is about 3× larger, and loose
  matches go up.
- **Word start only, no article stripping:** simplest, but "دفع" would not find "الدفع",
  which makes Arabic search feel broken.

## Consequences

- Words that merely begin with ال (e.g. "التزام") also gain a stripped form ("تزام"). The
  effect is a few extra hits, never a missed one.
- A matching mid-word fragment is not found. If users ask for it, trigram can be added as a
  second FTS table later, with a schema version bump.
