"use client";

import { useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { registerAiDocument, saveAiKnowledge, saveAiSettings } from "@/app/actions/ai";
import { FormMessage, useFieldError } from "@/components/form-errors";
import { SubmitButton } from "@/components/submit-button";
import { Field, Input, Select, Textarea, buttonClass } from "@/components/ui";
import { initialFormState } from "@/lib/forms";
import { createClient } from "@/lib/supabase/client";

const TOPICS = ["technique", "tactics", "biomechanics", "methodology", "other"] as const;

/** Añadir o editar un conocimiento propio. */
export function KnowledgeForm({ item }: { item?: { id: string; title: string; body: string; topic: string } }) {
  const t = useTranslations("AdminAi");
  const [state, action] = useActionState(saveAiKnowledge, initialFormState);
  const fieldError = useFieldError(state);
  const v = state.values ?? item ?? { title: "", body: "", topic: "technique" };
  const pre = item ? `k-${item.id}` : "k-new";
  return (
    <form action={action} className="space-y-3">
      <FormMessage state={state} />
      {item ? <input type="hidden" name="id" value={item.id} /> : null}
      <Field label={t("fTitle")} htmlFor={`${pre}-title`} error={fieldError("title")}>
        <Input id={`${pre}-title`} name="title" defaultValue={v.title} required />
      </Field>
      <Field label={t("fTopic")} htmlFor={`${pre}-topic`}>
        <Select id={`${pre}-topic`} name="topic" defaultValue={v.topic}>
          {TOPICS.map((x) => (
            <option key={x} value={x}>
              {t(`topics.${x}`)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("fBody")} htmlFor={`${pre}-body`} error={fieldError("body")}>
        <Textarea id={`${pre}-body`} name="body" rows={item ? 8 : 6} defaultValue={v.body} required />
      </Field>
      <SubmitButton>{item ? t("save") : t("add")}</SubmitButton>
    </form>
  );
}

/** Instrucciones de la IA y temas de investigación periódica. */
export function SettingsForm({ instructions, visionInstructions, topics, every, research }: { instructions: string; visionInstructions: string; topics: string[]; every: number; research: boolean }) {
  const t = useTranslations("AdminAi");
  const [state, action] = useActionState(saveAiSettings, initialFormState);
  return (
    <form action={action} className="space-y-3">
      <FormMessage state={state} />
      <Field label={t("fVisionInstructions")} htmlFor="ai-vision-instructions" hint={t("fVisionInstructionsHint")}>
        <Textarea id="ai-vision-instructions" name="vision_instructions" rows={6} defaultValue={visionInstructions} />
      </Field>
      <Field label={t("fInstructions")} htmlFor="ai-instructions" hint={t("fInstructionsHint")}>
        <Textarea id="ai-instructions" name="instructions" rows={6} defaultValue={instructions} />
      </Field>
      {research ? (
        <>
          <Field label={t("fTopics")} htmlFor="ai-topics" hint={t("fTopicsHint")}>
            <Textarea id="ai-topics" name="topics" rows={5} defaultValue={topics.join("\n")} />
          </Field>
          <Field label={t("fEvery")} htmlFor="ai-every" hint={t("fEveryHint")}>
            <Input id="ai-every" name="every" type="number" min={0} max={2160} defaultValue={every} />
          </Field>
        </>
      ) : (
        // Sin el servidor propio no hay investigación automática: se conservan los valores guardados
        <>
          <input type="hidden" name="topics" value={topics.join("\n")} />
          <input type="hidden" name="every" value={every} />
        </>
      )}
      <SubmitButton>{t("save")}</SubmitButton>
    </form>
  );
}

/** Subir un PDF: va al almacén privado y el servidor de IA lo convierte en conocimientos. */
export function PdfUpload() {
  const t = useTranslations("AdminAi");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const file = (form.elements.namedItem("pdf") as HTMLInputElement).files?.[0];
        const title = (form.elements.namedItem("pdfTitle") as HTMLInputElement).value.trim();
        if (!file) return;
        if (file.type !== "application/pdf" || file.size > 25 * 1024 * 1024) {
          setMsg(t("pdfInvalid"));
          return;
        }
        setBusy(true);
        setMsg(null);
        const path = `${crypto.randomUUID()}.pdf`;
        const { error } = await createClient().storage.from("ai-documents").upload(path, file, { contentType: "application/pdf" });
        const ok = !error && (await registerAiDocument(title || file.name.replace(/\.pdf$/i, ""), path)).ok;
        setBusy(false);
        setMsg(ok ? t("pdfUploaded") : t("pdfError"));
        if (ok) form.reset();
      }}
    >
      <div className="min-w-48 flex-1">
        <Field label={t("fPdfTitle")} htmlFor="pdfTitle">
          <Input id="pdfTitle" name="pdfTitle" />
        </Field>
      </div>
      <input name="pdf" type="file" accept="application/pdf" required className="text-sm file:mr-3 file:rounded-xl file:border-0 file:bg-brand file:px-3 file:py-2 file:font-bold file:text-brand-ink" />
      <button type="submit" className={buttonClass.primary} disabled={busy}>
        {busy ? t("uploading") : t("upload")}
      </button>
      {msg ? <p className="w-full text-sm">{msg}</p> : null}
    </form>
  );
}
