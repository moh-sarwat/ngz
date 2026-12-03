// zod speeds up schemas by compiling them with `new Function`, which the CSP forbids (no eval).
// Trying it anyway makes the page report a CSP violation, so it is switched off here. zod reads
// this setting when a schema is built, and the contracts build theirs as soon as they are
// imported, so main.tsx must import this file before anything else.
import { z } from "zod";

z.config({ jitless: true });
