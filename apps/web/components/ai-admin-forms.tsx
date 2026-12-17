"use client";

import { useTranslations } from "next-intl";
import { checkInstructions, normalizeInstructions, sha256Hex } from "@playnex/core";
import { useActionState, useEffect, useState } from "react";
import { registerAiDocument, saveAiAdvanced, saveAiKnowledge, saveAiSettings, testInstructionsCapacity, type SettingsState } from "@/app/actions/ai";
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

/**
 * Campo de instrucciones con contador en tiempo real (caracteres usados y disponibles), aviso si se
 * pasa del límite y la huella del texto calculada en el navegador para comprobar al guardar que lo
 * almacenado es exactamente lo escrito.
 */
function InstructionsField({
  id,
  name,
  label,
  hint,
  initial,
  onState,
}: {
  id: string;
  name: "instructions" | "vision_instructions" | "vision_instructions_v2";
  label: string;
  hint: string;
  initial: string;
  onState: (s: { over: boolean; pending: boolean }) => void;
}) {
  const t = useTranslations("AdminAi");
  const [text, setText] = useState(initial);
  const [sha, setSha] = useState<string | null>(null);
  const norm = normalizeInstructions(text);
  const c = checkInstructions(norm);
  useEffect(() => {
    let live = true;
    setSha(null);
    onState({ over: !c.ok, pending: true });
    sha256Hex(norm).then((h) => {
      if (!live) return;
      setSha(h);
      onState({ over: !c.ok, pending: false });
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [norm]);
  const prefix = name === "vision_instructions" ? "vision" : name === "vision_instructions_v2" ? "visionv2" : "instructions";
  return (
    <Field label={label} htmlFor={id} hint={hint}>
      <Textarea id={id} name={name} rows={name === "instructions" ? 6 : 14} value={text} onChange={(e) => setText(e.target.value)} aria-describedby={`${id}-count`} />
      <input type="hidden" name={`${prefix}_chars`} value={c.chars} />
      <input type="hidden" name={`${prefix}_sha256`} value={sha ?? ""} />
      <p id={`${id}-count`} data-testid={`${id}-count`} className={`mt-1 text-xs ${c.ok ? "text-muted" : "font-semibold text-red-700"}`} aria-live="polite">
        {t("counter", { used: c.chars.toLocaleString("es-ES"), max: c.max.toLocaleString("es-ES"), available: Math.max(0, c.available).toLocaleString("es-ES") })}
        {c.ok ? "" : ` · ${t("counterOver", { extra: (-c.available).toLocaleString("es-ES") })}`}
      </p>
    </Field>
  );
}

/** Instrucciones permanentes de la IA (Vision y generales) y temas de investigación periódica. */
export function SettingsForm({ instructions, visionInstructions, visionInstructionsV2, topics, every, research }: { instructions: string; visionInstructions: string; visionInstructionsV2: string | null; topics: string[]; every: number; research: boolean }) {
  const t = useTranslations("AdminAi");
  const [state, action] = useActionState(saveAiSettings, initialFormState as SettingsState);
  const [fields, setFields] = useState<Record<string, { over: boolean; pending: boolean }>>({});
  const blocked = Object.values(fields).some((f) => f.over);
  const pending = Object.values(fields).some((f) => f.pending);
  const vInit = state.values?.vision_instructions ?? visionInstructions;
  const iInit = state.values?.instructions ?? instructions;
  const v2Init = state.values?.vision_instructions_v2 ?? visionInstructionsV2;
  return (
    <form action={action} className="space-y-3">
      <FormMessage state={state} />
      {state.over?.length ? (
        <p className="text-sm text-red-700">{state.over.map((o) => t("overDetail", { field: t(`field.${o.field}`), chars: o.chars.toLocaleString("es-ES") })).join(" ")}</p>
      ) : null}
      {state.check?.length ? (
        <ul className="space-y-1 text-xs" data-testid="instructions-check">
          {state.check.map((c) => (
            <li key={c.field} className={c.intact ? "text-brand-ink" : "font-semibold text-red-700"}>
              {c.intact ? "✓ " : "✗ "}
              {t("checkLine", { field: t(`field.${c.field}`), chars: c.chars.toLocaleString("es-ES"), version: c.version, state: c.intact ? t("intact") : t("notIntact") })}
            </li>
          ))}
        </ul>
      ) : null}
      <InstructionsField
        key={`v-${vInit.length}-${state.success ?? ""}`}
        id="ai-vision-instructions"
        name="vision_instructions"
        label={t("fVisionInstructions")}
        hint={t("fVisionInstructionsHint")}
        initial={vInit}
        onState={(x) => setFields((f) => ({ ...f, vision: x }))}
      />
      {v2Init !== null ? (
        <InstructionsField
          key={`v2-${v2Init.length}-${state.success ?? ""}`}
          id="ai-vision-instructions-v2"
          name="vision_instructions_v2"
          label={t("fVisionInstructionsV2")}
          hint={t("fVisionInstructionsV2Hint")}
          initial={v2Init}
          onState={(x) => setFields((f) => ({ ...f, v2: x }))}
        />
      ) : null}
      <InstructionsField
        key={`i-${iInit.length}-${state.success ?? ""}`}
        id="ai-instructions"
        name="instructions"
        label={t("fInstructions")}
        hint={t("fInstructionsHint")}
        initial={iInit}
        onState={(x) => setFields((f) => ({ ...f, general: x }))}
      />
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
      {blocked ? <p className="text-sm font-semibold text-red-700">{t("blocked")}</p> : null}
      <SubmitButton disabled={blocked || pending}>{t("save")}</SubmitButton>
    </form>
  );
}

/** Prueba de capacidad en producción (no toca tus instrucciones reales). */
export function CapacityTest() {
  const t = useTranslations("AdminAi");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Awaited<ReturnType<typeof testInstructionsCapacity>> | null>(null);
  return (
    <div className="space-y-2">
      <button
        type="button"
        className={buttonClass.secondary}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setRes(await testInstructionsCapacity().catch(() => ({ results: [], error: "generic" })));
          setBusy(false);
        }}
      >
        {busy ? t("testing") : t("testCapacity")}
      </button>
      {res ? (
        <ul className="text-xs" data-testid="capacity-test">
          {res.error ? <li className="text-red-700">{t("testFailed")}</li> : null}
          {res.results.map((r) => (
            <li key={r.chars} className={r.intact ? "" : "font-semibold text-red-700"}>
              {r.intact ? "✓ " : "✗ "}
              {t("testLine", { chars: r.chars.toLocaleString("es-ES"), stored: r.stored.toLocaleString("es-ES"), state: r.intact ? t("intact") : t("notIntact") })}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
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

/** Versión de la evaluación, escala cualitativa, avisos de consumo y límites de chat. */
export function AdvancedForm({ evalCfg, bands, alerts, limits }: { evalCfg: { players: string; staff: string }; bands: { min: number; label: string }[]; alerts: number[]; limits: { chat_daily: number; analysis_chat_daily: number } }) {
  const t = useTranslations("AdminAi.advanced");
  const [state, action] = useActionState(saveAiAdvanced, initialFormState);
  return (
    <form action={action} className="space-y-3" data-testid="ai-advanced">
      <FormMessage state={state} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("players")} htmlFor="adv-players" hint={t("playersHint")}>
          <Select id="adv-players" name="players" defaultValue={evalCfg.players}>
            <option value="v1">{t("v1")}</option>
            <option value="v2">{t("v2")}</option>
          </Select>
        </Field>
        <Field label={t("staff")} htmlFor="adv-staff" hint={t("staffHint")}>
          <Select id="adv-staff" name="staff" defaultValue={evalCfg.staff}>
            <option value="v1">{t("v1")}</option>
            <option value="v2">{t("v2")}</option>
          </Select>
        </Field>
      </div>
      <Field label={t("bands")} htmlFor="adv-bands" hint={t("bandsHint")}>
        <Textarea id="adv-bands" name="bands" rows={8} defaultValue={bands.map((b) => `${b.min} ${b.label}`).join("\n")} />
      </Field>
      <Field label={t("alerts")} htmlFor="adv-alerts" hint={t("alertsHint")}>
        <Input id="adv-alerts" name="alerts" defaultValue={alerts.join(", ")} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("chatDaily")} htmlFor="adv-chat">
          <Input id="adv-chat" name="chat_daily" type="number" min={0} max={1000} defaultValue={limits.chat_daily} />
        </Field>
        <Field label={t("analysisChatDaily")} htmlFor="adv-achat">
          <Input id="adv-achat" name="analysis_chat_daily" type="number" min={0} max={1000} defaultValue={limits.analysis_chat_daily} />
        </Field>
      </div>
      <SubmitButton>{t("save")}</SubmitButton>
    </form>
  );
}
