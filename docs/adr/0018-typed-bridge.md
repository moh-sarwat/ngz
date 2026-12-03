# ADR-0018: How the typed bridge between the UI and the main process works

- Status: proposed (written at the M1.2 review; accepted when Mohamed merges the M1.2 PR)
- Date: 2026-12-03

## Context

SPEC §3 says the UI reaches the main process through one typed bridge, with every call
defined once in `contracts` as a zod schema, and every input validated. It does not say how
errors travel, which pages may call, how events are delivered, or which end checks replies.
M1.2 had to choose.

## Decision

1. **Calls and events are listed once** in `packages/contracts/src/api.ts`: each call has
   an input and an output schema, each event a payload schema. Names are `area.verb`. Inputs
   are always objects, so a field can be added without breaking older callers.
2. **The page gets exactly two functions**, `window.ngz.call(method, input)` and
   `window.ngz.on(event, listener)`. All calls share one IPC channel (`ngz:call`) and all
   events another (`ngz:event`). The preload does not validate. It keeps one IPC listener
   and hands each event to that event's own listeners. If one listener throws, the error is
   logged and the other listeners still get the event, as the browser does for DOM events.
3. **The main process checks every call before it runs**, in this order. The call must come
   from the app's own page (the frame's URL matches the UI's origin), else
   `API_SENDER_REFUSED`. The name must be a known call, else `API_UNKNOWN_CALL`. The input
   must pass its schema, else `API_INPUT_INVALID`.
4. **Errors travel as data, not as a rejected promise.** Each call returns
   `{ ok: true, value }` or `{ ok: false, error: { code, message } }`. Electron turns a thrown
   error into a plain `Error` and loses its `code`, which the UI needs in order to translate
   it. An `NgzError` keeps its code. Any other error is logged in the main process, and the
   UI gets only `API_FAILED`, with no details.
5. **The UI checks every reply and every event payload** against its schema
   (`API_OUTPUT_INVALID` if one fails). The main process does not check its own replies.
   It does check each event payload before sending it, because a wrong payload is a bug that
   is easier to find where it starts.
6. **zod runs without code generation in the UI** (`z.config({ jitless: true })`, set before
   any schema is built). zod's faster mode needs `new Function`, which the CSP forbids. Just
   trying it makes the page report a CSP violation.

## Alternatives rejected

- **One IPC channel per call:** the preload would need the full list of calls and would grow
  with every task. One channel and one place to validate keep it small.
- **Errors as rejected promises:** natural in TypeScript, but the error code is lost on the
  way across.
- **Checking replies in the main process too:** double the work on every call. The UI's
  check catches the same bugs.
- **Letting zod fall back by itself:** it works, but the page logs a CSP violation at every
  start, which would hide a real one.

## Consequences

A new call means adding schemas to `api.ts` and a handler in the main process; the compiler
refuses a missing handler. Calls work the same over HTTP later (the phone adapter), since
the result format does not depend on Electron. Schemas in the UI run somewhat slower without
code generation; at the sizes M1 handles this is not measurable.
