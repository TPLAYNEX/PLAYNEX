"use client";

import { AMERICANO_SIZES } from "@playnex/validation";
import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { addGuest, createAmericano, generateAmericanoRounds, joinAmericano, saveAmericanoScore } from "@/app/actions/americanos";
import { FormMessage, useFieldError } from "@/components/form-errors";
import { SubmitButton } from "@/components/submit-button";
import { Field, Input, Select } from "@/components/ui";
import { initialFormState } from "@/lib/forms";

export function CreateAmericanoForm({ timeZone, minDate }: { timeZone: string; minDate: string }) {
  const t = useTranslations("Americanos.form");
  const [state, action] = useActionState(createAmericano, initialFormState);
  const err = useFieldError(state);
  const v = state.values ?? {};
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2" noValidate>
      <input type="hidden" name="timeZone" value={timeZone} />
      <div className="sm:col-span-2">
        <FormMessage state={state} />
      </div>
      <div className="sm:col-span-2">
        <Field label={t("name")} htmlFor="a-name" error={err("name")}>
          <Input id="a-name" name="name" defaultValue={v.name ?? ""} placeholder={t("namePlaceholder")} />
        </Field>
      </div>
      <div className="sm:col-span-2">
        <Field label={t("location")} htmlFor="a-loc" error={err("locationName")}>
          <Input id="a-loc" name="locationName" defaultValue={v.locationName ?? ""} />
        </Field>
      </div>
      <Field label={t("date")} htmlFor="a-date" error={err("date")}>
        <Input id="a-date" name="date" type="date" min={minDate} defaultValue={v.date ?? minDate} />
      </Field>
      <Field label={t("time")} htmlFor="a-time" error={err("time")}>
        <Input id="a-time" name="time" type="time" step={900} defaultValue={v.time ?? "19:00"} />
      </Field>
      <Field label={t("players")} htmlFor="a-max">
        <Select id="a-max" name="maxPlayers" defaultValue={v.maxPlayers ?? "8"}>
          {AMERICANO_SIZES.map((n) => (
            <option key={n} value={n}>
              {t("playersOption", { n, courts: n / 4 })}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("points")} htmlFor="a-points" hint={t("pointsHint")}>
        <Select id="a-points" name="pointsPerMatch" defaultValue={v.pointsPerMatch ?? "24"}>
          {[16, 21, 24, 32].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("rounds")} htmlFor="a-rounds" hint={t("roundsHint")}>
        <Select id="a-rounds" name="rounds" defaultValue={v.rounds ?? ""}>
          <option value="">{t("roundsAll")}</option>
          {[3, 4, 5, 6, 7, 8, 10].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </Select>
      </Field>
      <div className="sm:col-span-2">
        <SubmitButton>{t("create")}</SubmitButton>
      </div>
    </form>
  );
}

export function GuestForm({ americanoId }: { americanoId: string }) {
  const t = useTranslations("Americanos");
  const [state, action] = useActionState(addGuest, initialFormState);
  const err = useFieldError(state);
  return (
    <form action={action} className="space-y-2" noValidate key={state.success ? Math.random() : "f"}>
      <input type="hidden" name="americanoId" value={americanoId} />
      <FormMessage state={state} />
      <div className="flex gap-2">
        <div className="flex-1">
          <Field label={t("guestName")} htmlFor="g-name" error={err("guestName")}>
            <Input id="g-name" name="guestName" />
          </Field>
        </div>
        <SubmitButton variant="secondary" className="mt-7 self-start">
          {t("addGuest")}
        </SubmitButton>
      </div>
    </form>
  );
}

export function AmericanoButton({ kind, id, label }: { kind: "join" | "generate"; id: string; label: string }) {
  const [state, action] = useActionState(kind === "join" ? joinAmericano : generateAmericanoRounds, initialFormState);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="id" value={id} />
      {state.error ? <FormMessage state={state} /> : null}
      <SubmitButton variant={kind === "join" ? "brand" : "primary"}>{label}</SubmitButton>
    </form>
  );
}

export function AmericanoScoreForm({
  matchId,
  points,
  score1,
  score2,
  label,
}: {
  matchId: string;
  points: number;
  score1: number | null;
  score2: number | null;
  label: string;
}) {
  const t = useTranslations("Americanos");
  const [state, action] = useActionState(saveAmericanoScore, initialFormState);
  const v = state.values ?? {};
  return (
    <form action={action} className="flex flex-wrap items-center gap-2" aria-label={label}>
      <input type="hidden" name="matchId" value={matchId} />
      <input type="hidden" name="points" value={points} />
      <input
        name="score1"
        inputMode="numeric"
        aria-label={t("scoreTeam", { n: 1 })}
        defaultValue={v.score1 ?? score1 ?? ""}
        className="w-14 rounded-md border border-ink/15 bg-surface px-2 py-1 text-center font-bold"
      />
      <span className="text-muted">–</span>
      <input
        name="score2"
        inputMode="numeric"
        aria-label={t("scoreTeam", { n: 2 })}
        defaultValue={v.score2 ?? score2 ?? ""}
        className="w-14 rounded-md border border-ink/15 bg-surface px-2 py-1 text-center font-bold"
      />
      <SubmitButton variant="secondary" className="h-8 px-3 text-xs">
        {t("save")}
      </SubmitButton>
      {state.error ? (
        <div className="w-full">
          <FormMessage state={state} />
        </div>
      ) : null}
    </form>
  );
}
