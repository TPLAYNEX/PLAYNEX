"use client";

import { LEVEL_STEPS } from "@playnex/validation";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import {
  cancelMatch,
  confirmResult,
  createClubMatch,
  createExternalMatch,
  disputeResult,
  joinMatch,
  leaveMatch,
  submitResult,
} from "@/app/actions/matches";
import { createBooking } from "@/app/actions/booking";
import { FormMessage, useFieldError } from "@/components/form-errors";
import { SubmitButton } from "@/components/submit-button";
import { Field, Input, Select } from "@/components/ui";
import { initialFormState, type FormState } from "@/lib/forms";

const ACTIONS = { join: joinMatch, leave: leaveMatch, cancel: cancelMatch, confirm: confirmResult, dispute: disputeResult };

/** Botón que ejecuta una acción del partido y muestra su error, si lo hay. */
export function MatchActionButton({
  kind,
  matchId,
  team,
  label,
  variant = "primary",
}: {
  kind: keyof typeof ACTIONS;
  matchId: string;
  team?: 1 | 2;
  label: string;
  variant?: "primary" | "secondary" | "brand";
}) {
  const [state, action] = useActionState(ACTIONS[kind], initialFormState);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="id" value={matchId} />
      {team ? <input type="hidden" name="team" value={team} /> : null}
      {state.error ? <FormMessage state={state} /> : null}
      <SubmitButton variant={variant} className="w-full">
        {label}
      </SubmitButton>
    </form>
  );
}

function LevelOptions() {
  const locale = useLocale();
  const nf = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (
    <>
      {LEVEL_STEPS.map((l) => (
        <option key={l} value={String(l)}>
          {nf.format(l)}
        </option>
      ))}
    </>
  );
}

/** Rango de nivel, competitivo y nota: común a todos los partidos. */
function MatchOptionsFields({ state, min, max }: { state: FormState; min: number; max: number }) {
  const t = useTranslations("Matches.form");
  const err = useFieldError(state);
  const v = state.values ?? {};
  return (
    <>
      <div className="grid grid-cols-2 gap-4">
        <Field label={t("levelMin")} htmlFor="m-min" error={err("levelMin")}>
          <Select id="m-min" name="levelMin" defaultValue={v.levelMin ?? String(min)}>
            <LevelOptions />
          </Select>
        </Field>
        <Field label={t("levelMax")} htmlFor="m-max" error={err("levelMax")}>
          <Select id="m-max" name="levelMax" defaultValue={v.levelMax ?? String(max)}>
            <LevelOptions />
          </Select>
        </Field>
      </div>
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          name="competitive"
          defaultChecked={v.competitive ? v.competitive === "on" : true}
          className="mt-1 h-4 w-4 accent-petrol"
        />
        <span>
          <span className="font-semibold">{t("competitive")}</span>
          <span className="block text-muted">{t("competitiveHelp")}</span>
        </span>
      </label>
      <Field label={t("note")} htmlFor="m-note" hint={t("noteHint")}>
        <Input id="m-note" name="note" maxLength={280} defaultValue={v.note ?? ""} />
      </Field>
    </>
  );
}

/** Confirmación de reserva: solo reservar, o reservar y abrir partido. */
export function ConfirmBookingChoice({
  courtId,
  startsAt,
  minutes,
  hasLevel,
  defaultMin,
  defaultMax,
}: {
  courtId: string;
  startsAt: string;
  minutes: number;
  hasLevel: boolean;
  defaultMin: number;
  defaultMax: number;
}) {
  const t = useTranslations("Matches.form");
  const tb = useTranslations("Booking");
  const [mode, setMode] = useState<"booking" | "match">("booking");
  const [bookingState, bookingAction] = useActionState(createBooking, initialFormState);
  const [matchState, matchAction] = useActionState(createClubMatch, initialFormState);
  const state = mode === "booking" ? bookingState : matchState;

  return (
    <div className="space-y-4">
      <fieldset className="grid gap-2 sm:grid-cols-2">
        <legend className="sr-only">{t("modeLegend")}</legend>
        {(["booking", "match"] as const).map((m) => (
          <label
            key={m}
            className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm ${
              mode === m ? "border-petrol bg-mist" : "border-ink/15 bg-surface"
            }`}
          >
            <input
              type="radio"
              name="mode"
              value={m}
              checked={mode === m}
              onChange={() => setMode(m)}
              className="mt-1 accent-petrol"
            />
            <span>
              <span className="font-semibold">{m === "booking" ? t("onlyBook") : t("openMatch")}</span>
              <span className="block text-muted">{m === "booking" ? t("onlyBookHelp") : t("openMatchHelp")}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <form action={mode === "booking" ? bookingAction : matchAction} className="space-y-4">
        <input type="hidden" name="courtId" value={courtId} />
        <input type="hidden" name="startsAt" value={startsAt} />
        <input type="hidden" name="minutes" value={minutes} />
        <FormMessage state={state} />
        {mode === "match" ? (
          hasLevel ? (
            <MatchOptionsFields state={matchState} min={defaultMin} max={defaultMax} />
          ) : (
            <p className="rounded-xl bg-mist p-3 text-sm">{t("needLevel")}</p>
          )
        ) : null}
        <SubmitButton className="w-full" pendingText={tb("confirming")}>
          {mode === "booking" ? tb("confirm") : t("bookAndOpen")}
        </SubmitButton>
      </form>
    </div>
  );
}

const TIMES = Array.from({ length: 34 }, (_, i) => {
  const m = 7 * 60 + i * 30;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${m % 60 ? "30" : "00"}`;
});

/** Partido en un sitio que no está en PuntoLab. */
export function ExternalMatchForm({
  defaultMin,
  defaultMax,
  timeZone,
  minDate,
  clubs,
}: {
  defaultMin: number;
  defaultMax: number;
  timeZone: string;
  minDate: string;
  /** Clubes de PuntoLab para elegir el lugar (nombre ya con la ciudad). */
  clubs: string[];
}) {
  const t = useTranslations("Matches.form");
  const [state, action] = useActionState(createExternalMatch, initialFormState);
  const err = useFieldError(state);
  const v = state.values ?? {};
  const initialPick = v.locationName ? (clubs.includes(v.locationName) ? v.locationName : "__other") : (clubs[0] ?? "__other");
  const [pick, setPick] = useState(initialPick);
  const [other, setOther] = useState(initialPick === "__other" ? (v.locationName ?? "") : "");
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="timeZone" value={timeZone} />
      <FormMessage state={state} />
      <input type="hidden" name="locationName" value={pick === "__other" ? other : pick} />
      <Field label={t("location")} htmlFor="m-loc" error={err("locationName")}>
        <Select id="m-loc" value={pick} onChange={(e) => setPick(e.target.value)}>
          {clubs.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
          <option value="__other">{t("otherPlace")}</option>
        </Select>
      </Field>
      {pick === "__other" ? (
        <Field label={t("otherPlaceName")} htmlFor="m-loc-other" hint={t("locationHint")}>
          <Input id="m-loc-other" value={other} maxLength={120} onChange={(e) => setOther(e.target.value)} />
        </Field>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={t("date")} htmlFor="m-date" error={err("date")}>
          <Input id="m-date" name="date" type="date" min={minDate} defaultValue={v.date ?? minDate} />
        </Field>
        <Field label={t("time")} htmlFor="m-time" error={err("time")}>
          <Select id="m-time" name="time" defaultValue={v.time ?? "19:00"}>
            {TIMES.map((tm) => (
              <option key={tm} value={tm}>
                {tm}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("duration")} htmlFor="m-min-d">
          <Select id="m-min-d" name="minutes" defaultValue={v.minutes ?? "90"}>
            {[60, 90, 120].map((m) => (
              <option key={m} value={m}>
                {t("minutes", { n: m })}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <MatchOptionsFields state={state} min={defaultMin} max={defaultMax} />
      <SubmitButton className="w-full">{t("create")}</SubmitButton>
    </form>
  );
}

/** Anotar el resultado: hasta 3 sets, juegos del equipo 1 y del equipo 2. */
export function ResultForm({ matchId, team1, team2 }: { matchId: string; team1: string; team2: string }) {
  const t = useTranslations("Matches.result");
  const [state, action] = useActionState(submitResult, initialFormState);
  const v = state.values ?? {};
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="id" value={matchId} />
      <FormMessage state={state} />
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th className="text-left font-semibold">{t("team")}</th>
            {[1, 2, 3].map((s) => (
              <th key={s} className="w-16 text-center font-semibold">
                {t("set", { n: s })}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {(["a", "b"] as const).map((side, i) => (
            <tr key={side}>
              <td className="py-1 pr-2">{i === 0 ? team1 : team2}</td>
              {[1, 2, 3].map((s) => (
                <td key={s} className="px-1 py-1">
                  <input
                    name={`s${s}${side}`}
                    inputMode="numeric"
                    maxLength={1}
                    aria-label={t("gamesLabel", { set: s, team: i + 1 })}
                    defaultValue={v[`s${s}${side}`] ?? ""}
                    className="w-full rounded-lg border border-ink/15 bg-surface px-2 py-2 text-center text-base font-bold outline-none focus:border-ink focus:ring-2 focus:ring-brand"
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-muted">{t("help")}</p>
      <SubmitButton>{t("submit")}</SubmitButton>
    </form>
  );
}

