"use client";

import { LEVEL_STEPS } from "@playnex/validation";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import {
  addCategory,
  createTournament,
  fillKnockout,
  generateDraw,
  recordTournamentResult,
  registerTeam,
  scheduleTournament,
} from "@/app/actions/tournaments";
import { FormMessage, useFieldError } from "@/components/form-errors";
import { SubmitButton } from "@/components/submit-button";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { initialFormState } from "@/lib/forms";

export function CreateTournamentForm({ organizationId, minDate }: { organizationId: string; minDate: string }) {
  const t = useTranslations("Tournaments.form");
  const [state, action] = useActionState(createTournament, initialFormState);
  const err = useFieldError(state);
  const v = state.values ?? {};
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2" noValidate>
      <input type="hidden" name="organizationId" value={organizationId} />
      <div className="sm:col-span-2">
        <FormMessage state={state} />
      </div>
      <div className="sm:col-span-2">
        <Field label={t("kind")} htmlFor="t-kind">
          <Select id="t-kind" name="kind" defaultValue={v.kind ?? "tournament"}>
            <option value="tournament">{t("kindTournament")}</option>
            <option value="league">{t("kindLeague")}</option>
          </Select>
        </Field>
      </div>
      <div className="sm:col-span-2">
        <Field label={t("name")} htmlFor="t-name" error={err("name")}>
          <Input id="t-name" name="name" defaultValue={v.name ?? ""} placeholder={t("namePlaceholder")} />
        </Field>
      </div>
      <Field label={t("startsOn")} htmlFor="t-start" error={err("startsOn")}>
        <Input id="t-start" name="startsOn" type="date" min={minDate} defaultValue={v.startsOn ?? ""} />
      </Field>
      <Field label={t("endsOn")} htmlFor="t-end" error={err("endsOn")}>
        <Input id="t-end" name="endsOn" type="date" min={minDate} defaultValue={v.endsOn ?? ""} />
      </Field>
      <Field label={t("registrationClosesOn")} htmlFor="t-close" error={err("registrationClosesOn")} hint={t("registrationHint")}>
        <Input id="t-close" name="registrationClosesOn" type="date" min={minDate} defaultValue={v.registrationClosesOn ?? ""} />
      </Field>
      <div className="sm:col-span-2">
        <Field label={t("description")} htmlFor="t-desc">
          <Textarea id="t-desc" name="description" rows={3} defaultValue={v.description ?? ""} />
        </Field>
      </div>
      <div className="sm:col-span-2">
        <SubmitButton>{t("create")}</SubmitButton>
      </div>
    </form>
  );
}

export function CategoryForm({ tournamentId }: { tournamentId: string }) {
  const t = useTranslations("Tournaments.category");
  const locale = useLocale();
  const nf = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const [state, action] = useActionState(addCategory, initialFormState);
  const err = useFieldError(state);
  const v = state.values ?? {};
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-3" noValidate>
      <input type="hidden" name="tournamentId" value={tournamentId} />
      <div className="sm:col-span-3">
        <FormMessage state={state} />
      </div>
      <Field label={t("name")} htmlFor="c-name" error={err("name")} hint={t("nameHint")}>
        <Input id="c-name" name="name" defaultValue={v.name ?? ""} />
      </Field>
      <Field label={t("levelMin")} htmlFor="c-min" error={err("levelMin")}>
        <Select id="c-min" name="levelMin" defaultValue={v.levelMin ?? "0"}>
          {LEVEL_STEPS.map((l) => (
            <option key={l} value={String(l)}>
              {nf.format(l)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("levelMax")} htmlFor="c-max" error={err("levelMax")}>
        <Select id="c-max" name="levelMax" defaultValue={v.levelMax ?? "7"}>
          {LEVEL_STEPS.map((l) => (
            <option key={l} value={String(l)}>
              {nf.format(l)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("entryFee")} htmlFor="c-fee" error={err("entryFee")} hint={t("entryFeeHint")}>
        <Input id="c-fee" name="entryFee" inputMode="decimal" defaultValue={v.entryFee ?? ""} placeholder="15,00" />
      </Field>
      <Field label={t("secondEntryFee")} htmlFor="c-fee2" error={err("secondEntryFee")} hint={t("secondEntryFeeHint")}>
        <Input id="c-fee2" name="secondEntryFee" inputMode="decimal" defaultValue={v.secondEntryFee ?? ""} placeholder="10,00" />
      </Field>
      <div />
      <Field label={t("maxTeamsOptional")} htmlFor="c-teams" error={err("maxTeams")} hint={t("optionalHint")}>
        <Input id="c-teams" name="maxTeams" type="number" min={2} max={128} defaultValue={v.maxTeams ?? ""} />
      </Field>
      <Field label={t("minTeamsOptional")} htmlFor="c-minteams" error={err("minTeams")} hint={t("optionalHint")}>
        <Input id="c-minteams" name="minTeams" type="number" min={2} max={128} defaultValue={v.minTeams ?? ""} />
      </Field>
      <p className="self-end text-xs text-muted">{t("formatLater")}</p>
      <div className="sm:col-span-3">
        <SubmitButton>{t("add")}</SubmitButton>
      </div>
    </form>
  );
}

export function RegisterTeamForm({ categoryId, slots = [] }: { categoryId: string; slots?: { id: string; text: string }[] }) {
  const t = useTranslations("Tournaments.register");
  const [state, action] = useActionState(registerTeam, initialFormState);
  const err = useFieldError(state);
  return (
    <form action={action} className="space-y-3" noValidate>
      <input type="hidden" name="categoryId" value={categoryId} />
      <FormMessage state={state} />
      <Field label={t("partnerUsername")} htmlFor={`p-${categoryId}`} error={err("partner") ?? err("partnerNotFound")} hint={t("partnerHint")}>
        <Input id={`p-${categoryId}`} name="partner" autoComplete="off" autoCapitalize="none" placeholder="@usuario" defaultValue={state.values?.partner ?? ""} />
      </Field>
      {slots.length ? (
        <fieldset>
          <legend className="text-sm font-semibold">{t("slots")}</legend>
          <p className="text-xs text-muted">{t("slotsHint")}</p>
          <div className="mt-2 grid gap-1 text-sm">
            {slots.map((s) => (
              <label key={s.id} className="flex items-center gap-2">
                <input type="checkbox" name="slotId" value={s.id} className="h-4 w-4 accent-petrol" />
                {s.text}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      <SubmitButton>{t("submit")}</SubmitButton>
    </form>
  );
}

/**
 * Hacer el cuadro: el organizador elige ahora el formato. En eliminatoria directa no hay grupos;
 * en grupos elige cuántas parejas hay en cada grupo y cuántas pasan.
 */
export function DrawForm({
  tournamentId,
  categoryId,
  teams,
  defaultFormat,
  label,
}: {
  tournamentId: string;
  categoryId: string;
  teams: number;
  defaultFormat: "groups_knockout" | "knockout" | "league";
  label: string;
}) {
  const t = useTranslations("Tournaments.draw");
  const tc = useTranslations("Tournaments.category");
  const [state, action] = useActionState(generateDraw, initialFormState);
  const err = useFieldError(state);
  const [format, setFormat] = useState(defaultFormat);
  const [size, setSize] = useState(String(Math.min(4, Math.max(2, teams))));
  const maxSize = Math.max(2, Math.min(16, teams));
  return (
    <form action={action} className="w-full space-y-3 rounded-xl bg-mist p-3" data-testid={`draw-${categoryId}`}>
      <input type="hidden" name="tournamentId" value={tournamentId} />
      <input type="hidden" name="categoryId" value={categoryId} />
      <FormMessage state={state} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t("format")} htmlFor={`f-${categoryId}`}>
          <Select id={`f-${categoryId}`} name="format" value={format} onChange={(e) => setFormat(e.target.value as typeof format)}>
            <option value="knockout">{tc("formatKnockout")}</option>
            <option value="groups_knockout">{tc("formatGroups")}</option>
            <option value="league">{tc("formatLeague")}</option>
          </Select>
        </Field>
        {format === "groups_knockout" ? (
          <>
            <Field label={tc("groupSize")} htmlFor={`gs-${categoryId}`} error={err("groupSize")}>
              <Select id={`gs-${categoryId}`} name="groupSize" value={size} onChange={(e) => setSize(e.target.value)}>
                {Array.from({ length: maxSize - 1 }, (_, i) => i + 2).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={tc("qualifiers")} htmlFor={`q-${categoryId}`} error={err("qualifiers")}>
              <Select id={`q-${categoryId}`} name="qualifiers" defaultValue="1">
                {Array.from({ length: Number(size) - 1 }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </Select>
            </Field>
          </>
        ) : null}
      </div>
      <p className="text-xs text-muted">{t(`help_${format}`, { teams })}</p>
      <SubmitButton>{label}</SubmitButton>
    </form>
  );
}

/** Pasar a la fase final. */
export function DrawButton({
  kind,
  tournamentId,
  categoryId,
  label,
}: {
  kind: "draw" | "knockout";
  tournamentId: string;
  categoryId: string;
  label: string;
}) {
  const [state, action] = useActionState(kind === "draw" ? generateDraw : fillKnockout, initialFormState);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="tournamentId" value={tournamentId} />
      <input type="hidden" name="categoryId" value={categoryId} />
      <FormMessage state={state} />
      <SubmitButton variant={kind === "draw" ? "primary" : "brand"}>{label}</SubmitButton>
    </form>
  );
}

/** Resultado compacto en la lista de partidos del panel del club. */
export function TournamentResultForm({ matchId, label }: { matchId: string; label: string }) {
  const t = useTranslations("Tournaments.result");
  const [state, action] = useActionState(recordTournamentResult, initialFormState);
  const v = state.values ?? {};
  return (
    <form action={action} className="space-y-2" aria-label={label}>
      <input type="hidden" name="matchId" value={matchId} />
      {state.error ? <FormMessage state={state} /> : null}
      <div className="flex flex-wrap items-center gap-1">
        {[1, 2, 3].map((s) => (
          <span key={s} className="inline-flex items-center gap-0.5">
            {(["a", "b"] as const).map((side) => (
              <input
                key={side}
                name={`s${s}${side}`}
                inputMode="numeric"
                maxLength={1}
                aria-label={t("games", { set: s, team: side === "a" ? 1 : 2 })}
                defaultValue={v[`s${s}${side}`] ?? ""}
                className="w-8 rounded-md border border-ink/15 bg-surface px-1 py-1 text-center text-sm font-bold"
              />
            ))}
            {s < 3 ? <span className="mx-1 text-muted">·</span> : null}
          </span>
        ))}
        <SubmitButton variant="secondary" className="ml-2 h-8 px-3 text-xs">
          {t("save")}
        </SubmitButton>
      </div>
    </form>
  );
}

export function ScheduleForm({
  tournamentId,
  courts,
  defaultDate,
}: {
  tournamentId: string;
  courts: { id: string; name: string }[];
  defaultDate: string;
}) {
  const t = useTranslations("Tournaments.schedule");
  const [state, action] = useActionState(scheduleTournament, initialFormState);
  const err = useFieldError(state);
  const v = state.values ?? {};
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-3" noValidate>
      <input type="hidden" name="tournamentId" value={tournamentId} />
      <div className="sm:col-span-3">
        <FormMessage state={state} />
      </div>
      <Field label={t("date")} htmlFor="s-date">
        <Input id="s-date" name="date" type="date" defaultValue={v.date ?? defaultDate} />
      </Field>
      <Field label={t("time")} htmlFor="s-time" error={err("time")}>
        <Input id="s-time" name="time" type="time" step={900} defaultValue={v.time ?? "09:00"} />
      </Field>
      <Field label={t("slot")} htmlFor="s-slot">
        <Select id="s-slot" name="slotMinutes" defaultValue={v.slotMinutes ?? "60"}>
          {[45, 60, 75, 90, 120].map((m) => (
            <option key={m} value={m}>
              {t("minutes", { n: m })}
            </option>
          ))}
        </Select>
      </Field>
      <fieldset className="sm:col-span-3">
        <legend className="text-sm font-semibold">{t("courts")}</legend>
        {err("courtIds") ? <p className="mt-1 text-sm text-red-700">{t("pickCourt")}</p> : null}
        <div className="mt-2 flex flex-wrap gap-3">
          {courts.map((c) => (
            <label key={c.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="courtIds" value={c.id} defaultChecked className="h-4 w-4 accent-petrol" />
              {c.name}
            </label>
          ))}
        </div>
      </fieldset>
      <p className="text-xs text-muted sm:col-span-3">{t("help")}</p>
      <div className="sm:col-span-3">
        <SubmitButton>{t("submit")}</SubmitButton>
      </div>
    </form>
  );
}
