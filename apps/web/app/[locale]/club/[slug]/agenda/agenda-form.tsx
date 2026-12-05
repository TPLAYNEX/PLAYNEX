"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { createClubBooking } from "@/app/actions/booking";
import { FormMessage, useFieldError } from "@/components/form-errors";
import { SubmitButton } from "@/components/submit-button";
import { Field, Input, Select } from "@/components/ui";
import { initialFormState } from "@/lib/forms";

const TIMES = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);
const MINUTES = [30, 60, 90, 120, 150, 180, 240];

export function AgendaForm({
  courts,
  date,
  timeZone,
  canBook,
}: {
  courts: { id: string; name: string }[];
  date: string;
  timeZone: string;
  canBook: boolean;
}) {
  const t = useTranslations("Agenda");
  const [state, action] = useActionState(createClubBooking, initialFormState);
  const err = useFieldError(state);
  const v = state.values ?? {};
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2" noValidate key={date}>
      <input type="hidden" name="date" value={date} />
      <input type="hidden" name="timeZone" value={timeZone} />
      <div className="sm:col-span-2">
        <FormMessage state={state} />
      </div>
      <Field label={t("kind")} htmlFor="a-kind">
        <Select id="a-kind" name="kind" defaultValue={v.kind ?? (canBook ? "booking" : "block")}>
          {canBook ? <option value="booking">{t("kindBooking")}</option> : null}
          <option value="block">{t("kindBlock")}</option>
        </Select>
      </Field>
      <Field label={t("court")} htmlFor="a-court">
        <Select id="a-court" name="courtId" defaultValue={v.courtId ?? courts[0]?.id}>
          {courts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("time")} htmlFor="a-time" error={err("time")}>
        <Select id="a-time" name="time" defaultValue={v.time ?? "18:00"}>
          {TIMES.map((tm) => (
            <option key={tm} value={tm}>
              {tm}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("length")} htmlFor="a-minutes">
        <Select id="a-minutes" name="minutes" defaultValue={v.minutes ?? "90"}>
          {MINUTES.map((m) => (
            <option key={m} value={m}>
              {t("minutes", { n: m })}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("customerName")} htmlFor="a-name" error={err("customerName")} hint={t("customerHint")}>
        <Input id="a-name" name="customerName" defaultValue={v.customerName ?? ""} />
      </Field>
      <Field label={t("note")} htmlFor="a-note">
        <Input id="a-note" name="note" defaultValue={v.note ?? ""} />
      </Field>
      <div className="sm:col-span-2">
        <SubmitButton>{t("add")}</SubmitButton>
      </div>
    </form>
  );
}
