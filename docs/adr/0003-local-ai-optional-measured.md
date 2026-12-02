# ADR-0003: Local AI via node-llama-cpp, optional and chosen by measurement

- Status: accepted (default model to be decided in M2)
- Date: 2026-12-02

## Context

NGZ is local-only. The weakest supported machine is 8 GB RAM with no GPU. Small models are
improving fast, so any model named today will be outdated soon.

## Decision

- Runtime: node-llama-cpp (llama.cpp bindings, GGUF models) in an Electron utility process.
  Output constrained by a JSON schema grammar; the project field is an enum of the
  shortlisted slugs plus `none`, so the model cannot invent projects.
- Optional OpenAI-compatible adapter (Ollama, LM Studio, llama-server), localhost by default.
- The AI only fills gaps after deterministic tokens and rules; it never blocks saving.
- The default model is the smallest that passes the eval gates in `docs/SPEC.md`
  (project ≥ 90%, type ≥ 85%, p50 ≤ 1.5 s, p95 ≤ 4 s, ≤ 3 GB, on 8 GB CPU-only).
  First-round candidates: Gemma 4 E2B/E4B, MiniCPM5-2B, Qwen3.5-4B, Phi-4-mini.
- If no model passes, NGZ ships rules-only by default with AI as opt-in.

## Alternatives rejected

- **Requiring Ollama**: a second install for every user.
- **Cloud APIs**: break the local-only promise.
- **Picking a model by reputation**: unverifiable on the target hardware.

## Consequences

The `eval/` harness is a first-class package. New models join `models.yaml` only with an
eval report.
