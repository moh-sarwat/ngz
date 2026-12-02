# Starting NGZ with Claude Code

1. **Create the repo.** Make an empty folder `ngz`, copy everything from this kit into it,
   then run `git init`.
2. **Add the full spec.** Open the NGZ spec doc, use its Export menu → Markdown, and save
   the file as `docs/SPEC.md`.
3. **Open it in VS Code** and start Claude Code in the folder (`claude`).
4. **Paste this first prompt:**

```
Read CLAUDE.md, then docs/SPEC.md, docs/VAULT_FORMAT.md, docs/ROADMAP.md and docs/adr/.
We are starting milestone M0. Enter plan mode and propose a plan for task M0.1 only:
the files you'll create, the exact versions you'll pin, the CI workflow, and how I can
verify it worked. Flag anything in the docs that looks inconsistent or underspecified
before writing code. Wait for my OK.
```

5. **After each task**, Claude Code tells you how to check it. Run that, then reply
   "approved, next task" or give corrections. Decisions you make get recorded as ADRs.

Tip: keep one Claude Code session per task. Ending a session after each merged task keeps
the context clean; CLAUDE.md and the docs carry everything the next session needs.
