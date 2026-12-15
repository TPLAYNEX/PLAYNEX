"use client";

import { STROKES } from "@playnex/validation";
import { useTranslations } from "next-intl";
import { useActionState, useRef, useState } from "react";
import type { StrokeGuide } from "@playnex/core";
import { addCoach, addLabel, completeSession, createMethodologyVersion, invitePlayer, requestCoach, saveMethodologyName, setVisionPlan, saveExercise, saveKnowledge, saveStrokeGuide, saveVisionProfile } from "@/app/actions/vision";
import { FormMessage, useFieldError } from "@/components/form-errors";
import { SubmitButton } from "@/components/submit-button";
import { buttonClass, Field, Input, Select, Textarea } from "@/components/ui";
import { initialFormState } from "@/lib/forms";

const GOALS = ["technique", "fitness", "competition", "level_up", "fun", "injury_prevention"] as const;

export function VisionProfileForm({
  initial,
}: {
  initial: { experienceYears: number | null; goals: string[]; sessionsPerWeek: number; sessionMinutes: number; dominantHand: string | null };
}) {
  const t = useTranslations("Vision.profile");
  const [state, action] = useActionState(saveVisionProfile, initialFormState);
  const err = useFieldError(state);
  return (
    <form action={action} className="space-y-5" noValidate>
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("hand")} htmlFor="vp-hand">
          <Select id="vp-hand" name="dominantHand" defaultValue={initial.dominantHand ?? ""}>
            <option value="">—</option>
            <option value="right">{t("right")}</option>
            <option value="left">{t("left")}</option>
          </Select>
        </Field>
        <Field label={t("experience")} htmlFor="vp-exp" error={err("experienceYears")}>
          <Input id="vp-exp" name="experienceYears" type="number" min={0} max={80} step={0.5} defaultValue={initial.experienceYears ?? ""} />
        </Field>
        <Field label={t("sessions")} htmlFor="vp-ses" error={err("sessionsPerWeek")}>
          <Select id="vp-ses" name="sessionsPerWeek" defaultValue={String(initial.sessionsPerWeek)}>
            {[1, 2, 3, 4, 5, 6, 7].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("minutes")} htmlFor="vp-min" error={err("sessionMinutes")}>
          <Select id="vp-min" name="sessionMinutes" defaultValue={String(initial.sessionMinutes)}>
            {[20, 30, 45, 60, 90].map((n) => (
              <option key={n} value={n}>
                {t("minutesOption", { n })}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <fieldset>
        <legend className="text-sm font-semibold">{t("goals")}</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {GOALS.map((g) => (
            <label key={g} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="goals" value={g} defaultChecked={initial.goals.includes(g)} className="h-4 w-4 accent-petrol" />
              {t(`goalOptions.${g}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <SubmitButton>{t("save")}</SubmitButton>
    </form>
  );
}

export function SessionDoneForm({ sessionId }: { sessionId: string }) {
  const t = useTranslations("Vision.plan");
  const [state, action] = useActionState(completeSession, initialFormState);
  return (
    <form action={action} className="mt-3 grid gap-3 sm:grid-cols-[120px_1fr_auto] sm:items-end">
      <input type="hidden" name="id" value={sessionId} />
      <Field label={t("effort")} htmlFor={`ef-${sessionId}`}>
        <Select id={`ef-${sessionId}`} name="effort" defaultValue="6">
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("feeling")} htmlFor={`fe-${sessionId}`}>
        <Input id={`fe-${sessionId}`} name="feeling" maxLength={500} />
      </Field>
      <SubmitButton variant="brand">{t("done")}</SubmitButton>
      {state.error ? (
        <div className="sm:col-span-3">
          <FormMessage state={state} />
        </div>
      ) : null}
    </form>
  );
}

export function MethodologyForm({ initialJson }: { initialJson: string }) {
  const t = useTranslations("Vision.admin");
  const [state, action] = useActionState(createMethodologyVersion, initialFormState);
  const v = state.values ?? {};
  return (
    <form action={action} className="space-y-3">
      <FormMessage state={state} />
      {v.detail ? <p className="text-sm text-red-700">{v.detail}</p> : null}
      <Field label={t("versionName")} htmlFor="m-name">
        <Input id="m-name" name="name" defaultValue={v.name ?? ""} />
      </Field>
      <Field label={t("config")} htmlFor="m-config" hint={t("configHint")}>
        <Textarea id="m-config" name="config" rows={16} className="font-mono text-xs" defaultValue={v.config ?? initialJson} spellCheck={false} />
      </Field>
      <Field label={t("notes")} htmlFor="m-notes">
        <Textarea id="m-notes" name="notes" rows={3} defaultValue={v.notes ?? ""} />
      </Field>
      <SubmitButton>{t("createVersion")}</SubmitButton>
    </form>
  );
}

export function ExerciseForm() {
  const t = useTranslations("Vision.admin");
  const [state, action] = useActionState(saveExercise, initialFormState);
  const err = useFieldError(state);
  const v = state.values ?? {};
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2" noValidate key={state.success ? Date.now() : "f"}>
      <div className="sm:col-span-2">
        <FormMessage state={state} />
      </div>
      <Field label={t("exCode")} htmlFor="e-code" error={err("code")} hint={t("exCodeHint")}>
        <Input id="e-code" name="code" defaultValue={v.code ?? ""} />
      </Field>
      <Field label={t("exName")} htmlFor="e-name" error={err("name")}>
        <Input id="e-name" name="name" defaultValue={v.name ?? ""} />
      </Field>
      <div className="sm:col-span-2">
        <Field label={t("exDescription")} htmlFor="e-desc" error={err("description")}>
          <Textarea id="e-desc" name="description" rows={3} defaultValue={v.description ?? ""} />
        </Field>
      </div>
      <Field label={t("exTargets")} htmlFor="e-targets" error={err("targets")} hint={t("exTargetsHint")}>
        <Input id="e-targets" name="targets" defaultValue={v.targets ?? ""} />
      </Field>
      <Field label={t("exEquipment")} htmlFor="e-eq">
        <Input id="e-eq" name="equipment" defaultValue={v.equipment ?? ""} />
      </Field>
      <div className="grid grid-cols-3 gap-3 sm:col-span-2 sm:grid-cols-6">
        <Field label={t("exLevelMin")} htmlFor="e-lmin">
          <Input id="e-lmin" name="levelMin" type="number" step={0.25} min={0} max={7} defaultValue={v.levelMin ?? "0"} />
        </Field>
        <Field label={t("exLevelMax")} htmlFor="e-lmax" error={err("levelMax")}>
          <Input id="e-lmax" name="levelMax" type="number" step={0.25} min={0} max={7} defaultValue={v.levelMax ?? "7"} />
        </Field>
        <Field label={t("exMinAge")} htmlFor="e-age">
          <Input id="e-age" name="minAge" type="number" min={4} max={99} defaultValue={v.minAge ?? "6"} />
        </Field>
        <Field label={t("exMinutes")} htmlFor="e-min">
          <Input id="e-min" name="minutes" type="number" min={2} max={120} defaultValue={v.minutes ?? "10"} />
        </Field>
        <Field label={t("exDifficulty")} htmlFor="e-dif">
          <Select id="e-dif" name="difficulty" defaultValue={v.difficulty ?? "2"}>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="sm:col-span-2">
        <SubmitButton>{t("addExercise")}</SubmitButton>
      </div>
    </form>
  );
}

/** Etiquetado experto: marcar inicio y fin de cada golpe sobre el vídeo. */
export function LabelTool({ videoId, src }: { videoId: string; src: string }) {
  const t = useTranslations("Vision.admin");
  const ref = useRef<HTMLVideoElement>(null);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [state, action] = useActionState(addLabel, initialFormState);
  const now = () => (ref.current ? ref.current.currentTime.toFixed(2) : "");
  return (
    <div className="space-y-4">
      <video ref={ref} src={src} controls playsInline className="w-full rounded-2xl bg-black" />
      <form action={action} className="grid gap-3 sm:grid-cols-3">
        <input type="hidden" name="videoId" value={videoId} />
        <div className="sm:col-span-3">
          <FormMessage state={state} />
        </div>
        <Field label={t("start")} htmlFor="l-start">
          <div className="flex gap-2">
            <Input id="l-start" name="start" value={start} onChange={(e) => setStart(e.target.value)} inputMode="decimal" />
            <button type="button" className={buttonClass.secondary} onClick={() => setStart(now())}>
              {t("mark")}
            </button>
          </div>
        </Field>
        <Field label={t("end")} htmlFor="l-end">
          <div className="flex gap-2">
            <Input id="l-end" name="end" value={end} onChange={(e) => setEnd(e.target.value)} inputMode="decimal" />
            <button type="button" className={buttonClass.secondary} onClick={() => setEnd(now())}>
              {t("mark")}
            </button>
          </div>
        </Field>
        <Field label={t("stroke")} htmlFor="l-stroke">
          <Select id="l-stroke" name="stroke" defaultValue="derecha_plana">
            {STROKES.map((s) => (
              <option key={s} value={s}>
                {t(`strokes.${s}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("quality")} htmlFor="l-quality">
          <Select id="l-quality" name="quality" defaultValue="correct">
            {(["correct", "improvable", "error"] as const).map((q) => (
              <option key={q} value={q}>
                {t(`qualities.${q}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("errors")} htmlFor="l-errors" hint={t("errorsHint")}>
          <Input id="l-errors" name="errors" />
        </Field>
        <Field label={t("note")} htmlFor="l-note">
          <Input id="l-note" name="note" maxLength={500} />
        </Field>
        <div className="sm:col-span-3">
          <SubmitButton>{t("addLabel")}</SubmitButton>
        </div>
      </form>
    </div>
  );
}

/** Editor de la guía de un golpe: tomas, pasos y posición biomecánica (una línea por elemento). */
export function StrokeGuideForm({ guide }: { guide: StrokeGuide }) {
  const t = useTranslations("Vision.admin");
  const tv = useTranslations("Vision.analyzer.views");
  const tcat = useTranslations("Vision.categories");
  const [state, action] = useActionState(saveStrokeGuide, initialFormState);
  const err = useFieldError(state);
  const v = state.values ?? {};
  const stepsText = guide.steps.map((s) => [s.title, s.detail, s.joints ?? ""].join(" | ").replace(/( \| )+$/, "")).join("\n");
  const posText = guide.positions
    .map((p) => [p.phase, p.cue, p.metric ?? "", p.min ?? "", p.max ?? "", p.topic ?? ""].join(" | ").replace(/( \| )+$/, ""))
    .join("\n");
  const id = `g-${guide.stroke}`;
  return (
    <form action={action} className="grid gap-3" noValidate>
      <FormMessage state={state} />
      <input type="hidden" name="stroke" value={guide.stroke} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t("guideName")} htmlFor={`${id}-name`} error={err("name")}>
          <Input id={`${id}-name`} name="name" defaultValue={v.name ?? guide.name} />
        </Field>
        <Field label={t("guideRequired")} htmlFor={`${id}-req`}>
          <Select id={`${id}-req`} name="requiredView" defaultValue={v.requiredView ?? guide.required_view}>
            {(["back", "side", "front"] as const).map((x) => (
              <option key={x} value={x}>
                {tv(x)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("guideCategory")} htmlFor={`${id}-cat`}>
          <Select id={`${id}-cat`} name="category" defaultValue={v.category ?? guide.category}>
            {(["attack", "defense", "transition", "other"] as const).map((c) => (
              <option key={c} value={c}>
                {tcat(c)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("guideStatus")} htmlFor={`${id}-status`}>
          <Select id={`${id}-status`} name="status" defaultValue={v.status ?? guide.status}>
            <option value="draft">{t("guideDraft")}</option>
            <option value="validated">{t("guideValidated")}</option>
          </Select>
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="active" defaultChecked={guide.active} className="h-4 w-4 accent-petrol" />
        {t("guideActive")}
      </label>
      <fieldset className="text-sm">
        <legend className="font-semibold">{t("guideOptional")}</legend>
        <div className="mt-1 flex flex-wrap gap-4">
          {(["back", "side", "front"] as const).map((x) => (
            <label key={x} className="flex items-center gap-2">
              <input type="checkbox" name="optionalViews" value={x} defaultChecked={guide.optional_views.includes(x)} className="h-4 w-4 accent-petrol" />
              {tv(x)}
            </label>
          ))}
        </div>
      </fieldset>
      <Field label={t("guideObjective")} htmlFor={`${id}-obj`}>
        <Textarea id={`${id}-obj`} name="objective" rows={3} defaultValue={v.objective ?? guide.objective ?? ""} />
      </Field>
      <Field label={t("guideSteps")} htmlFor={`${id}-steps`} error={err("steps")} hint={t("guideStepsHint")}>
        <Textarea id={`${id}-steps`} name="steps" rows={8} defaultValue={v.steps ?? stepsText} />
      </Field>
      <Field label={t("guidePositions")} htmlFor={`${id}-pos`} error={err("positions")} hint={t("guidePositionsHint")}>
        <Textarea id={`${id}-pos`} name="positions" rows={7} defaultValue={v.positions ?? posText} />
      </Field>
      <div>
        <SubmitButton>{t("guideSave")}</SubmitButton>
      </div>
    </form>
  );
}

/** El jugador vincula a su entrenador o club por email. */
export function AddCoachForm() {
  const t = useTranslations("Vision.coaches");
  const [state, action] = useActionState(addCoach, initialFormState);
  const err = useFieldError(state);
  return (
    <form action={action} className="grid gap-3" noValidate>
      <FormMessage state={state} />
      <Field label={t("email")} htmlFor="coach-email" error={err("email")} hint={t("emailHint")}>
        <Input id="coach-email" name="email" type="email" autoComplete="off" defaultValue={state.values?.email ?? ""} />
      </Field>
      <div>
        <SubmitButton>{t("add")}</SubmitButton>
      </div>
    </form>
  );
}

/** Editor de un artículo de la memoria de metodología (vacío = artículo nuevo). */
export function KnowledgeForm({
  article,
}: {
  article?: { id: string; slug: string; title: string; category: string; metric: string | null; stroke_category: string | null; tags: string[]; body: string; status: string };
}) {
  const t = useTranslations("Vision.memory");
  const tc = useTranslations("Vision.categories");
  const [state, action] = useActionState(saveKnowledge, initialFormState);
  const err = useFieldError(state);
  const v = state.values ?? {};
  const id = `k-${article?.slug ?? "new"}`;
  return (
    <form action={action} className="grid gap-3" noValidate>
      <FormMessage state={state} />
      {article ? <input type="hidden" name="id" value={article.id} /> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("titleField")} htmlFor={`${id}-title`} error={err("title")}>
          <Input id={`${id}-title`} name="title" defaultValue={v.title ?? article?.title ?? ""} />
        </Field>
        <Field label={t("slug")} htmlFor={`${id}-slug`} error={err("slug")} hint={t("slugHint")}>
          <Input id={`${id}-slug`} name="slug" defaultValue={v.slug ?? article?.slug ?? ""} />
        </Field>
        <Field label={t("category")} htmlFor={`${id}-cat`}>
          <Select id={`${id}-cat`} name="category" defaultValue={v.category ?? article?.category ?? "faq"}>
            {(["general", "improve", "technique", "faq"] as const).map((c) => (
              <option key={c} value={c}>
                {t(`categories.${c}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("status")} htmlFor={`${id}-status`}>
          <Select id={`${id}-status`} name="status" defaultValue={v.status ?? article?.status ?? "draft"}>
            <option value="draft">{t("draft")}</option>
            <option value="validated">{t("validated")}</option>
          </Select>
        </Field>
        <Field label={t("metric")} htmlFor={`${id}-metric`} hint={t("metricHint")} error={err("metric")}>
          <Input id={`${id}-metric`} name="metric" defaultValue={v.metric ?? article?.metric ?? ""} />
        </Field>
        <Field label={t("strokeCategory")} htmlFor={`${id}-sc`}>
          <Select id={`${id}-sc`} name="strokeCategory" defaultValue={v.strokeCategory ?? article?.stroke_category ?? ""}>
            <option value="">—</option>
            {(["attack", "defense", "transition"] as const).map((c) => (
              <option key={c} value={c}>
                {tc(c)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label={t("tags")} htmlFor={`${id}-tags`} hint={t("tagsHint")}>
        <Input id={`${id}-tags`} name="tags" defaultValue={v.tags ?? article?.tags.join(", ") ?? ""} />
      </Field>
      <Field label={t("body")} htmlFor={`${id}-body`} error={err("body")}>
        <Textarea id={`${id}-body`} name="body" rows={10} defaultValue={v.body ?? article?.body ?? ""} />
      </Field>
      <div>
        <SubmitButton>{article ? t("save") : t("create")}</SubmitButton>
      </div>
    </form>
  );
}

/** El entrenador invita a un jugador por email. */
export function InvitePlayerForm() {
  const t = useTranslations("Vision.coach");
  const [state, action] = useActionState(invitePlayer, initialFormState);
  const err = useFieldError(state);
  return (
    <form action={action} className="grid gap-3" noValidate>
      <FormMessage state={state} />
      <Field label={t("inviteUsername")} htmlFor="invite-username" error={err("username")} hint={t("inviteHint")}>
        <Input id="invite-username" name="username" autoComplete="off" autoCapitalize="none" placeholder="@usuario" defaultValue={state.values?.username ?? ""} />
      </Field>
      <div>
        <SubmitButton>{t("invite")}</SubmitButton>
      </div>
    </form>
  );
}

/** El equipo PuntoLab asigna el plan de Vision a un jugador (mientras el cobro no esté activado). */
export function VisionPlanForm() {
  const t = useTranslations("Vision.plans");
  const [state, action] = useActionState(setVisionPlan, initialFormState);
  const err = useFieldError(state);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-3 sm:items-end" noValidate>
      <div className="sm:col-span-3">
        <FormMessage state={state} />
      </div>
      <Field label={t("email")} htmlFor="plan-email" error={err("email")}>
        <Input id="plan-email" name="email" type="email" defaultValue={state.values?.email ?? ""} />
      </Field>
      <Field label={t("plan")} htmlFor="plan-plan">
        <Select id="plan-plan" name="plan" defaultValue="pro">
          <option value="free">{t("free")}</option>
          <option value="pro">{t("pro")}</option>
        </Select>
      </Field>
      <div>
        <SubmitButton>{t("assign")}</SubmitButton>
      </div>
    </form>
  );
}

/** El jugador pide la metodología de un entrenador por su nombre de usuario. */
export function RequestCoachForm() {
  const t = useTranslations("Vision.methodology");
  const [state, action] = useActionState(requestCoach, initialFormState);
  const err = useFieldError(state);
  return (
    <form action={action} className="grid gap-3" noValidate data-testid="request-coach-form">
      <FormMessage state={state} />
      <Field label={t("coachUsername")} htmlFor="coach-username" error={err("username")} hint={t("requestHint")}>
        <Input id="coach-username" name="username" autoComplete="off" autoCapitalize="none" placeholder="@entrenador" defaultValue={state.values?.username ?? ""} />
      </Field>
      <div>
        <SubmitButton>{t("request")}</SubmitButton>
      </div>
    </form>
  );
}

/** Nombre de la metodología del entrenador. */
export function MethodologyNameForm({ initial }: { initial: string }) {
  const t = useTranslations("Vision.methodology");
  const [state, action] = useActionState(saveMethodologyName, initialFormState);
  const err = useFieldError(state);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end" noValidate data-testid="methodology-name-form">
      <div className="sm:col-span-2">
        <FormMessage state={state} />
      </div>
      <Field label={t("nameLabel")} htmlFor="methodology-name" error={err("name")}>
        <Input id="methodology-name" name="name" maxLength={60} defaultValue={state.values?.name ?? initial} placeholder={t("namePlaceholder")} />
      </Field>
      <SubmitButton variant="secondary">{t("saveName")}</SubmitButton>
    </form>
  );
}
