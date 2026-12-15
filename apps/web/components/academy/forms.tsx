"use client";

import { EXERCISE_KINDS, TRAINING_PHASES, trainingMinutes, type ExerciseKind, type TrainingExercise, type TrainingPhase } from "@playnex/core";
import { useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { createAcademy, inviteMember, savePlayerNotes, saveTraining } from "@/app/actions/academy";
import { FormMessage, useFieldError } from "@/components/form-errors";
import { SubmitButton } from "@/components/submit-button";
import { buttonClass, Field, Input, Select, Textarea } from "@/components/ui";
import { RichText } from "@/components/vision/learn-chat";
import { initialFormState } from "@/lib/forms";

export function CreateAcademyForm() {
  const t = useTranslations("Academy");
  const [state, action] = useActionState(createAcademy, initialFormState);
  const err = useFieldError(state);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end" noValidate>
      <div className="sm:col-span-2">
        <FormMessage state={state} />
      </div>
      <Field label={t("name")} htmlFor="ac-name" error={err("name")}>
        <Input id="ac-name" name="name" maxLength={120} defaultValue={state.values?.name ?? ""} />
      </Field>
      <SubmitButton>{t("create")}</SubmitButton>
    </form>
  );
}

/** Invitar por el email de la cuenta de PuntoLab (solo usuarios registrados). */
export function InviteMemberForm({ academyId, canInviteCoach }: { academyId: string; canInviteCoach: boolean }) {
  const t = useTranslations("Academy");
  const [state, action] = useActionState(inviteMember, initialFormState);
  const err = useFieldError(state);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end" noValidate data-testid="academy-invite">
      <div className="sm:col-span-3">
        <FormMessage state={state} />
      </div>
      <input type="hidden" name="academyId" value={academyId} />
      <Field label={t("inviteEmail")} htmlFor="ac-email" error={err("email")} hint={t("inviteHint")}>
        <Input id="ac-email" name="email" type="email" autoComplete="off" defaultValue={state.values?.email ?? ""} />
      </Field>
      <Field label={t("inviteRole")} htmlFor="ac-role">
        <Select id="ac-role" name="role" defaultValue={state.values?.role ?? "player"}>
          <option value="player">{t("roles.player")}</option>
          {canInviteCoach ? <option value="coach">{t("roles.coach")}</option> : null}
        </Select>
      </Field>
      <SubmitButton>{t("invite")}</SubmitButton>
    </form>
  );
}

type Recipient = { user_id: string; name: string; role: string };
type Row = { phase: TrainingPhase; kind: ExerciseKind; minutes: string; text: string };

/**
 * Editor de entrenamiento: título, notas y ejercicios (parte del entrenamiento, tipo de ejercicio,
 * minutos y descripción), y a quién se envía.
 */
export function TrainingEditor({
  academyId,
  training,
  recipients,
  assigned,
}: {
  academyId: string;
  training: { id: string; title: string; notes: string | null; exercises: TrainingExercise[] } | null;
  recipients: Recipient[];
  assigned: string[];
}) {
  const t = useTranslations("Academy");
  const tp = useTranslations("Academy.phases");
  const tk = useTranslations("Academy.kinds");
  const [state, action] = useActionState(saveTraining, initialFormState);
  const err = useFieldError(state);
  const empty = (phase: TrainingPhase = "warmup"): Row => ({ phase, kind: "live_ball", minutes: "10", text: "" });
  const [rows, setRows] = useState<Row[]>(
    training?.exercises.length ? training.exercises.map((e) => ({ ...e, minutes: String(e.minutes) })) : [empty("warmup"), empty("activation"), empty("technical")],
  );
  const set = (i: number, patch: Partial<Row>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, d: -1 | 1) =>
    setRows((r) => {
      const j = i + d;
      if (j < 0 || j >= r.length) return r;
      const c = [...r];
      [c[i], c[j]] = [c[j]!, c[i]!];
      return c;
    });
  const valid = rows.filter((r) => r.text.trim() && Number(r.minutes) > 0).map((r) => ({ ...r, minutes: Number(r.minutes) }));
  const total = trainingMinutes(valid).total;

  return (
    <form action={action} className="space-y-5" noValidate data-testid="training-editor">
      <FormMessage state={state} />
      <input type="hidden" name="academyId" value={academyId} />
      {training ? <input type="hidden" name="id" value={training.id} /> : null}
      <input type="hidden" name="exercises" value={JSON.stringify(rows.map((r) => ({ ...r, minutes: Number(r.minutes) || 0 })))} />

      <Field label={t("trainingTitle")} htmlFor="tr-title" error={err("title")}>
        <Input id="tr-title" name="title" maxLength={160} defaultValue={training?.title ?? ""} placeholder={t("trainingTitlePlaceholder")} />
      </Field>
      <Field label={t("trainingNotes")} htmlFor="tr-notes">
        <Textarea id="tr-notes" name="notes" rows={2} maxLength={4000} defaultValue={training?.notes ?? ""} />
      </Field>

      <div className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-bold">{t("exercises")}</h2>
          <p className="text-sm font-semibold text-petrol" data-testid="training-total">
            {t("total", { n: total })}
          </p>
        </div>
        {rows.map((r, i) => (
          <div key={i} className="space-y-2 rounded-2xl border border-ink/10 bg-surface p-3" data-testid="exercise-row">
            <div className="grid gap-2 sm:grid-cols-[1fr_1fr_6rem]">
              <Field label={t("phase")} htmlFor={`ex-phase-${i}`}>
                <Select id={`ex-phase-${i}`} value={r.phase} onChange={(e) => set(i, { phase: e.target.value as TrainingPhase })}>
                  {TRAINING_PHASES.map((p) => (
                    <option key={p} value={p}>
                      {tp(p)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t("kind")} htmlFor={`ex-kind-${i}`}>
                <Select id={`ex-kind-${i}`} value={r.kind} onChange={(e) => set(i, { kind: e.target.value as ExerciseKind })}>
                  {EXERCISE_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {tk(k)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t("minutesLabel")} htmlFor={`ex-min-${i}`}>
                <Input id={`ex-min-${i}`} type="number" inputMode="numeric" min={1} max={240} value={r.minutes} onChange={(e) => set(i, { minutes: e.target.value })} />
              </Field>
            </div>
            <Field label={t("exerciseText")} htmlFor={`ex-text-${i}`}>
              <Textarea id={`ex-text-${i}`} rows={2} maxLength={2000} value={r.text} onChange={(e) => set(i, { text: e.target.value })} placeholder={t("exercisePlaceholder")} />
            </Field>
            <div className="flex flex-wrap gap-3 text-xs font-semibold">
              <button type="button" className="text-petrol hover:underline disabled:opacity-40" onClick={() => move(i, -1)} disabled={i === 0}>
                ↑ {t("up")}
              </button>
              <button type="button" className="text-petrol hover:underline disabled:opacity-40" onClick={() => move(i, 1)} disabled={i === rows.length - 1}>
                ↓ {t("down")}
              </button>
              <button type="button" className="text-red-600 hover:underline" onClick={() => setRows((x) => x.filter((_, j) => j !== i))}>
                {t("removeExercise")}
              </button>
            </div>
          </div>
        ))}
        <button type="button" className={buttonClass.secondary} onClick={() => setRows((r) => [...r, empty(r.at(-1)?.phase ?? "warmup")])} data-testid="add-exercise">
          + {t("addExercise")}
        </button>
      </div>

      <fieldset className="space-y-2 rounded-2xl border border-ink/10 bg-surface p-4">
        <legend className="px-1 text-lg font-bold">{t("sendTo")}</legend>
        <p className="text-xs text-muted">{t("sendToHelp")}</p>
        {recipients.length ? (
          <div className="grid gap-1 sm:grid-cols-2">
            {recipients.map((m) => (
              <label key={m.user_id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="assign" value={m.user_id} defaultChecked={assigned.includes(m.user_id)} className="h-4 w-4 accent-petrol" />
                <span>
                  {m.name} <span className="text-xs text-muted">· {t(`roles.${m.role}` as "roles.player")}</span>
                </span>
              </label>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted">{t("noRecipients")}</p>
        )}
      </fieldset>

      <SubmitButton pendingText={t("saving")}>{t("saveTraining")}</SubmitButton>
    </form>
  );
}

/** Observaciones del entrenador sobre el jugador. */
export function PlayerNotesForm({ academyId, playerId, initial }: { academyId: string; playerId: string; initial: string }) {
  const t = useTranslations("Academy");
  const [state, action] = useActionState(savePlayerNotes, initialFormState);
  return (
    <form action={action} className="space-y-3" data-testid="player-notes">
      <FormMessage state={state} />
      <input type="hidden" name="academyId" value={academyId} />
      <input type="hidden" name="playerId" value={playerId} />
      <Field label={t("notes")} htmlFor="pl-notes" hint={t("notesHint")}>
        <Textarea id="pl-notes" name="notes" rows={5} maxLength={8000} defaultValue={state.values?.notes ?? initial} placeholder={t("notesPlaceholder")} />
      </Field>
      <SubmitButton>{t("saveNotes")}</SubmitButton>
    </form>
  );
}

/** La IA propone qué mejorar del jugador y qué entrenar (se guarda la última propuesta). */
export function AiPlayerProposal({ academyId, playerId, initial, initialAt }: { academyId: string; playerId: string; initial: string | null; initialAt: string | null }) {
  const t = useTranslations("Academy");
  const [text, setText] = useState(initial ?? "");
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");

  async function run() {
    setState("loading");
    setText("");
    const res = await fetch("/api/ai/academy-player", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ academyId, playerId }),
    }).catch(() => null);
    if (!res?.ok || !res.body) return setState("error");
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let got = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let i: number;
      while ((i = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, i);
        buffer = buffer.slice(i + 2);
        const ev = /^event: (.*)$/m.exec(block)?.[1];
        const data = /^data: (.*)$/m.exec(block)?.[1];
        if (ev !== "token" || data === undefined) continue;
        try {
          got += JSON.parse(data);
          setText(got);
        } catch {
          /* bloque incompleto */
        }
      }
    }
    setState(got ? "idle" : "error");
  }

  return (
    <div className="space-y-3" data-testid="ai-player-proposal">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted">{initialAt && text === initial ? t("aiFrom", { date: new Date(initialAt).toLocaleDateString() }) : t("aiHint")}</p>
        <button type="button" className={buttonClass.primary} onClick={run} disabled={state === "loading"}>
          {state === "loading" ? t("aiLoading") : text ? t("aiRefresh") : t("aiAsk")}
        </button>
      </div>
      {state === "error" ? <p className="text-sm text-red-600">{t("aiError")}</p> : null}
      {text ? (
        <div className="whitespace-pre-line rounded-2xl bg-mist p-4 text-sm leading-relaxed">
          <RichText text={text} />
        </div>
      ) : null}
    </div>
  );
}
