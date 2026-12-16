"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { importReferences } from "@/app/actions/references";
import { FormMessage } from "@/components/form-errors";
import { SubmitButton } from "@/components/submit-button";
import { Field } from "@/components/ui";
import { initialFormState } from "@/lib/forms";

/** Importar (de forma privada) el archivo de la base de conocimiento GNOHUB y sus PDF originales. */
export function ReferencesImportForm() {
  const t = useTranslations("Vision.references");
  const [state, action] = useActionState(importReferences, initialFormState);
  return (
    <form action={action} className="space-y-3" data-testid="references-import">
      <FormMessage state={state} />
      <Field label={t("file")} htmlFor="ref-file" hint={t("fileHint")}>
        <input id="ref-file" name="file" type="file" accept="application/json,.json" required className="block w-full text-sm" />
      </Field>
      <Field label={t("pdfs")} htmlFor="ref-pdfs" hint={t("pdfsHint")}>
        <input id="ref-pdfs" name="pdfs" type="file" accept="application/pdf" multiple className="block w-full text-sm" />
      </Field>
      <SubmitButton>{t("import")}</SubmitButton>
    </form>
  );
}
