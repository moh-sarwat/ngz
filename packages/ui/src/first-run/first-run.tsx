// The first run (docs/SPEC.md "First run", ADR-0022): the welcome screen, then, only after a
// new vault is made, the projects step and the guided first entry. Opening an existing vault
// goes straight to the app.
import type { VaultStatus } from "@ngz/contracts";
import { useState } from "react";
import type { ApiClient } from "../api/client.js";
import { FirstEntryStep } from "./first-entry-step.js";
import { ProjectsStep } from "./projects-step.js";
import { Welcome } from "./welcome.js";

type Step =
  | { readonly name: "welcome" }
  | { readonly name: "projects" }
  | { readonly name: "entry"; readonly slug: string | undefined };

export function FirstRun({
  api,
  status,
  onOpened,
  onDone,
}: {
  api: ApiClient;
  status: VaultStatus;
  /** A vault was opened or made; the steps may go on. */
  onOpened: (status: VaultStatus) => void;
  /** A vault is open and the steps are over. */
  onDone: () => void;
}) {
  const [step, setStep] = useState<Step>({ name: "welcome" });
  switch (step.name) {
    case "welcome":
      return (
        <Welcome
          api={api}
          status={status}
          onOpened={(created, opened) => {
            onOpened(opened);
            if (created) setStep({ name: "projects" });
            else onDone();
          }}
        />
      );
    case "projects":
      return <ProjectsStep api={api} onDone={(slug) => setStep({ name: "entry", slug })} />;
    case "entry":
      return <FirstEntryStep api={api} slug={step.slug} onDone={onDone} />;
  }
}
