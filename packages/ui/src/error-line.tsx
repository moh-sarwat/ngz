// Why a call failed, in the UI's language, with the error code kept as is, left to right, so a
// user can quote it (ADR-0020).
import { NgzError, type NgzErrorCode } from "@ngz/contracts";
import { useTranslation } from "react-i18next";
import type { Messages } from "./i18n/en.js";

type Explained = Exclude<keyof Messages["errors"], "codeLabel" | "other">;

const EXPLAINED: readonly string[] = [
  "VAULT_NOT_FOUND",
  "VAULT_READ_FAILED",
  "VAULT_WRITE_FAILED",
  "VAULT_FILE_INVALID",
  "VAULT_FOLDER_NOT_EMPTY",
  "VAULT_FILE_EXISTS",
  "VAULT_FILE_CHANGED",
  "VAULT_FILE_NOT_FOUND",
] satisfies readonly Explained[];

/** The code of a failed call: an NgzError's own, else `API_FAILED`. */
export function errorCode(error: unknown): NgzErrorCode {
  return error instanceof NgzError ? error.code : "API_FAILED";
}

/** The key under `errors.` that explains a failed call, or `other`. */
export function errorKey(error: unknown): Explained | "other" {
  const code = errorCode(error);
  return EXPLAINED.includes(code) ? (code as Explained) : "other";
}

export function ErrorLine({ code }: { code: NgzErrorCode }) {
  const { t } = useTranslation();
  const key = EXPLAINED.includes(code) ? code : "other";
  return (
    <p className="error" role="alert">
      {t(`errors.${key}`)} {t("errors.codeLabel")} <bdi className="error-code">{code}</bdi>
    </p>
  );
}
