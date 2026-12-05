// The chips under the capture input: what saving the line would set, as `entry.preview` read
// it (ADR-0023). A field the rules found in the words, rather than a typed token, is marked
// as found. Each chip is isolated in <bdi> so Arabic and English chips sit side by side.
import type { CapturePreview } from "@ngz/contracts";
import { useTranslation } from "react-i18next";

interface Chip {
  readonly key: string;
  /** What the chip is, for screen readers: "Project". */
  readonly kind: "project" | "type" | "status" | "person" | "when" | "due" | "tag";
  /** For `status`, the status key; the chip shows its name in the app's language. */
  readonly text: string;
  readonly found: boolean;
  /** Shown on hover: a project's slug. */
  readonly title?: string;
}

export function chipsOf(preview: CapturePreview, language: string): Chip[] {
  const chips: Chip[] = [];
  if (preview.project !== undefined) {
    const p = preview.project;
    chips.push({
      key: "project",
      kind: "project",
      text: p.name,
      found: p.by === "rules",
      title: `#${p.slug}`,
    });
  }
  if (preview.type !== undefined) {
    const t = preview.type;
    const text = language === "ar" ? t.labelAr : t.label;
    chips.push({ key: "type", kind: "type", text, found: t.by === "rules" });
  }
  if (preview.status !== undefined) {
    chips.push({ key: "status", kind: "status", text: preview.status, found: false });
  }
  for (const h of preview.people) {
    chips.push({ key: `person:${h}`, kind: "person", text: `@${h}`, found: false });
  }
  if (preview.when !== undefined) {
    const w = preview.when;
    chips.push({
      key: "when",
      kind: "when",
      text: w.value.replace("T", " "),
      found: w.by === "rules",
    });
  }
  if (preview.due !== undefined) {
    chips.push({
      key: "due",
      kind: "due",
      text: preview.due.value,
      found: preview.due.by === "rules",
    });
  }
  for (const tag of preview.tags) {
    chips.push({ key: `tag:${tag}`, kind: "tag", text: `+${tag}`, found: false });
  }
  return chips;
}

export function Chips({ preview }: { preview: CapturePreview }) {
  const { t, i18n } = useTranslation();
  const chips = chipsOf(preview, i18n.language);
  if (chips.length === 0) return null;
  return (
    <ul className="chips" aria-label={t("capture.chips.label")}>
      {chips.map((chip) => (
        <li key={chip.key} className={chip.found ? "chip found" : "chip"} title={chip.title}>
          <span className="chip-kind">{t(`capture.chips.${chip.kind}`)}</span>{" "}
          <bdi>{chip.kind === "status" ? t(`project.status.${chip.text}`) : chip.text}</bdi>
          {chip.found ? <span className="visually-hidden"> {t("capture.chips.found")}</span> : null}
        </li>
      ))}
    </ul>
  );
}
