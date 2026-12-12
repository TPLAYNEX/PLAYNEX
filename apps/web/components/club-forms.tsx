"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import {
  addCourtWindow,
  addClosure,
  addCourt,
  addPriceRule,
  inviteMember,
  saveBookingSettings,
  saveOpeningHours,
  saveVenue,
} from "@/app/actions/club";
import { FormMessage, useFieldError } from "@/components/form-errors";
import { SubmitButton } from "@/components/submit-button";
import { Field, Input, Select } from "@/components/ui";
import { initialFormState } from "@/lib/forms";

/** Horas cada 30 minutos de 00:00 a 24:00. */
const TIMES = Array.from({ length: 49 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);

function TimeSelect({ id, name, defaultValue, label }: { id: string; name: string; defaultValue: string; label: string }) {
  return (
    <Select id={id} name={name} defaultValue={defaultValue} aria-label={label} className="mt-0">
      {TIMES.map((t) => (
        <option key={t} value={t}>
          {t}
        </option>
      ))}
    </Select>
  );
}

function Hidden({ values }: { values: Record<string, string> }) {
  return (
    <>
      {Object.entries(values).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
    </>
  );
}

// Sede ------------------------------------------------------------------------

export type VenueValues = {
  id: string;
  organization_id: string;
  name: string;
  address_line: string | null;
  city: string;
  postal_code: string | null;
  phone: string | null;
};

export function VenueForm({ venue }: { venue: VenueValues }) {
  const t = useTranslations("ClubPanel.venue");
  const [state, action] = useActionState(saveVenue, initialFormState);
  const err = useFieldError(state);
  const v = state.values;
  return (
    <form action={action} className="grid gap-5 sm:grid-cols-2" noValidate>
      <Hidden values={{ venueId: venue.id }} />
      <div className="sm:col-span-2">
        <FormMessage state={state} />
      </div>
      <Field label={t("name")} htmlFor="v-name" error={err("name")}>
        <Input id="v-name" name="name" defaultValue={v?.name ?? venue.name} required />
      </Field>
      <Field label={t("phone")} htmlFor="v-phone" error={err("phone")}>
        <Input id="v-phone" name="phone" type="tel" defaultValue={v?.phone ?? venue.phone ?? ""} />
      </Field>
      <div className="sm:col-span-2">
        <Field label={t("address")} htmlFor="v-address" error={err("addressLine")}>
          <Input id="v-address" name="addressLine" defaultValue={v?.addressLine ?? venue.address_line ?? ""} autoComplete="street-address" />
        </Field>
      </div>
      <Field label={t("city")} htmlFor="v-city" error={err("city")}>
        <Input id="v-city" name="city" defaultValue={v?.city ?? venue.city} required />
      </Field>
      <Field label={t("postalCode")} htmlFor="v-postal" error={err("postalCode")}>
        <Input id="v-postal" name="postalCode" defaultValue={v?.postalCode ?? venue.postal_code ?? ""} autoComplete="postal-code" />
      </Field>
      <div className="sm:col-span-2">
        <SubmitButton>{t("save")}</SubmitButton>
      </div>
    </form>
  );
}

// Horario -----------------------------------------------------------------------

export type HoursRow = { weekday: number; opens_at: string; closes_at: string };

export function OpeningHoursForm({
  venueId,
  organizationId,
  hours,
}: {
  venueId: string;
  organizationId: string;
  hours: HoursRow[];
}) {
  const t = useTranslations("ClubPanel.hours");
  const tDays = useTranslations("Weekdays");
  const [state, action] = useActionState(saveOpeningHours, initialFormState);
  const isNew = hours.length === 0;

  return (
    <form action={action} className="space-y-4">
      <Hidden values={{ venueId, organizationId }} />
      <FormMessage state={state} />
      {isNew ? <p className="text-sm text-muted">{t("suggested")}</p> : null}
      <div className="divide-y divide-ink/10 rounded-xl border border-ink/10 bg-white">
        {[1, 2, 3, 4, 5, 6, 7].map((day) => {
          const row = hours.find((h) => h.weekday === day);
          const closed = !isNew && !row;
          const open = row?.opens_at.slice(0, 5) ?? "09:00";
          const close = row ? (row.closes_at.startsWith("24") ? "24:00" : row.closes_at.slice(0, 5)) : "23:00";
          const invalid = state.fields?.includes(`day${day}`);
          return (
            <div key={day} className={`flex flex-wrap items-center gap-3 p-3 ${invalid ? "bg-red-50" : ""}`}>
              <span className="w-28 font-semibold">{tDays(String(day))}</span>
              <TimeSelect id={`day${day}_open`} name={`day${day}_open`} defaultValue={open} label={t("opens", { day: tDays(String(day)) })} />
              <span className="text-muted">–</span>
              <TimeSelect id={`day${day}_close`} name={`day${day}_close`} defaultValue={close} label={t("closes", { day: tDays(String(day)) })} />
              <label className="ml-auto flex items-center gap-2 text-sm">
                <input type="checkbox" name={`day${day}_closed`} defaultChecked={closed} />
                {t("closed")}
              </label>
              {invalid ? <p className="w-full text-sm text-red-600">{t("invalid")}</p> : null}
            </div>
          );
        })}
      </div>
      <SubmitButton>{t("save")}</SubmitButton>
    </form>
  );
}

export function ClosureForm({ venueId, organizationId }: { venueId: string; organizationId: string }) {
  const t = useTranslations("ClubPanel.closures");
  const [state, action] = useActionState(addClosure, initialFormState);
  const err = useFieldError(state);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-[1fr_1fr_2fr_auto] sm:items-end" noValidate>
      <Hidden values={{ venueId, organizationId }} />
      <div className="sm:col-span-4">
        <FormMessage state={state} />
      </div>
      <Field label={t("from")} htmlFor="c-from" error={err("startsOn")}>
        <Input id="c-from" name="startsOn" type="date" required />
      </Field>
      <Field label={t("to")} htmlFor="c-to" error={err("endsOn")}>
        <Input id="c-to" name="endsOn" type="date" required />
      </Field>
      <Field label={t("reason")} htmlFor="c-reason">
        <Input id="c-reason" name="reason" placeholder={t("reasonPlaceholder")} />
      </Field>
      <SubmitButton variant="secondary">{t("add")}</SubmitButton>
    </form>
  );
}

// Pistas ------------------------------------------------------------------------

export function CourtForm({ venueId, organizationId, nextName }: { venueId: string; organizationId: string; nextName: string }) {
  const t = useTranslations("ClubPanel.courts");
  const [state, action] = useActionState(addCourt, initialFormState);
  const err = useFieldError(state);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2" noValidate key={nextName}>
      <Hidden values={{ venueId, organizationId }} />
      <div className="sm:col-span-2">
        <FormMessage state={state} />
      </div>
      <Field label={t("name")} htmlFor="ct-name" error={err("name")}>
        <Input id="ct-name" name="name" defaultValue={nextName} required />
      </Field>
      <Field label={t("type")} htmlFor="ct-type">
        <Select id="ct-type" name="courtType" defaultValue="indoor">
          <option value="indoor">{t("types.indoor")}</option>
          <option value="covered">{t("types.covered")}</option>
          <option value="outdoor">{t("types.outdoor")}</option>
        </Select>
      </Field>
      <div className="flex flex-wrap gap-6 text-sm sm:col-span-2">
        <label className="flex items-center gap-2">
          <input type="checkbox" name="isPanoramic" />
          {t("panoramic")}
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="hasLighting" defaultChecked />
          {t("lighting")}
        </label>
      </div>
      <div className="sm:col-span-2">
        <SubmitButton>{t("add")}</SubmitButton>
      </div>
    </form>
  );
}

// Tarifas -----------------------------------------------------------------------

export function PriceRuleForm({
  organizationId,
  courts,
  currency,
}: {
  organizationId: string;
  courts: { id: string; name: string }[];
  currency: string;
}) {
  const t = useTranslations("ClubPanel.prices");
  const tDays = useTranslations("Weekdays");
  const [state, action] = useActionState(addPriceRule, initialFormState);
  const err = useFieldError(state);
  const v = state.values ?? {};
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2" noValidate>
      <Hidden values={{ organizationId }} />
      <div className="sm:col-span-2">
        <FormMessage state={state} />
      </div>
      <Field label={t("name")} htmlFor="p-name" error={err("name")}>
        <Input id="p-name" name="name" defaultValue={v.name ?? ""} placeholder={t("namePlaceholder")} required />
      </Field>
      <Field label={t("price", { currency })} htmlFor="p-price" error={err("price")} hint={t("priceHint")}>
        <Input id="p-price" name="price" inputMode="decimal" defaultValue={v.price ?? ""} required />
      </Field>
      <fieldset className="sm:col-span-2">
        <legend className="text-sm font-semibold">{t("days")}</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {[1, 2, 3, 4, 5, 6, 7].map((d) => (
            <label key={d} className="flex items-center gap-2 rounded-xl border border-ink/15 bg-white px-3 py-2 text-sm has-checked:border-ink has-checked:bg-brand/20">
              <input type="checkbox" name={`wd${d}`} defaultChecked={v[`wd${d}`] === "on"} />
              {tDays(String(d))}
            </label>
          ))}
        </div>
        {err("weekdays") ? <p className="mt-1 text-sm text-red-600">{err("weekdays")}</p> : null}
      </fieldset>
      <Field label={t("from")} htmlFor="p-from" error={err("startsAt")}>
        <TimeSelect id="p-from" name="startsAt" defaultValue={v.startsAt ?? "09:00"} label={t("from")} />
      </Field>
      <Field label={t("to")} htmlFor="p-to" error={err("endsAt")}>
        <TimeSelect id="p-to" name="endsAt" defaultValue={v.endsAt ?? "24:00"} label={t("to")} />
      </Field>
      <Field label={t("courts")} htmlFor="p-court">
        <Select id="p-court" name="courtId" defaultValue={v.courtId ?? "all"}>
          <option value="all">{t("allCourts")}</option>
          {courts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("customer")} htmlFor="p-customer">
        <Select id="p-customer" name="customerType" defaultValue={v.customerType ?? "general"}>
          <option value="general">{t("customers.general")}</option>
          <option value="member">{t("customers.member")}</option>
        </Select>
      </Field>
      <div className="sm:col-span-2">
        <SubmitButton>{t("add")}</SubmitButton>
      </div>
    </form>
  );
}

// Ajustes de reserva --------------------------------------------------------------

export type SettingsValues = {
  durations: number[];
  slot_step_minutes: number;
  min_advance_minutes: number;
  max_advance_days: number;
  free_cancel_hours: number;
  late_cancel_refund_percent: number;
};

export function BookingSettingsForm({ organizationId, settings }: { organizationId: string; settings: SettingsValues }) {
  const t = useTranslations("ClubPanel.settings");
  const [state, action] = useActionState(saveBookingSettings, initialFormState);
  const err = useFieldError(state);
  return (
    <form action={action} className="space-y-6" noValidate>
      <Hidden values={{ organizationId }} />
      <FormMessage state={state} />
      <fieldset>
        <legend className="text-sm font-semibold">{t("durations")}</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {[60, 90, 120, 30, 45, 75, 105, 150, 180].map((d) => (
            <label key={d} className="flex items-center gap-2 rounded-xl border border-ink/15 bg-white px-3 py-2 text-sm has-checked:border-ink has-checked:bg-brand/20">
              <input type="checkbox" name={`dur${d}`} defaultChecked={settings.durations.includes(d)} />
              {t("minutes", { n: d })}
            </label>
          ))}
        </div>
        {err("durations") ? <p className="mt-1 text-sm text-red-600">{err("durations")}</p> : null}
      </fieldset>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label={t("step")} htmlFor="s-step" hint={t("stepHint")}>
          <Select id="s-step" name="slotStepMinutes" defaultValue={String(settings.slot_step_minutes)}>
            <option value="15">{t("minutes", { n: 15 })}</option>
            <option value="30">{t("minutes", { n: 30 })}</option>
            <option value="60">{t("minutes", { n: 60 })}</option>
          </Select>
        </Field>
        <Field label={t("maxAdvance")} htmlFor="s-max" error={err("maxAdvanceDays")}>
          <Input id="s-max" name="maxAdvanceDays" type="number" min={1} max={365} defaultValue={settings.max_advance_days} />
        </Field>
        <Field label={t("minAdvance")} htmlFor="s-min" error={err("minAdvanceMinutes")} hint={t("minAdvanceHint")}>
          <Input id="s-min" name="minAdvanceMinutes" type="number" min={0} max={10080} defaultValue={settings.min_advance_minutes} />
        </Field>
        <Field label={t("freeCancel")} htmlFor="s-cancel" error={err("freeCancelHours")} hint={t("freeCancelHint")}>
          <Input id="s-cancel" name="freeCancelHours" type="number" min={0} max={168} defaultValue={settings.free_cancel_hours} />
        </Field>
        <Field label={t("lateRefund")} htmlFor="s-refund" error={err("lateCancelRefundPercent")} hint={t("lateRefundHint")}>
          <Input id="s-refund" name="lateCancelRefundPercent" type="number" min={0} max={100} defaultValue={settings.late_cancel_refund_percent} />
        </Field>
      </div>
      <SubmitButton>{t("save")}</SubmitButton>
    </form>
  );
}

// Equipo ------------------------------------------------------------------------

export function InviteMemberForm({ organizationId }: { organizationId: string }) {
  const t = useTranslations("ClubPanel.team");
  const tRole = useTranslations("Roles");
  const [state, action] = useActionState(inviteMember, initialFormState);
  const err = useFieldError(state);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-[2fr_1fr_auto] sm:items-end" noValidate>
      <Hidden values={{ organizationId }} />
      <div className="sm:col-span-3">
        <FormMessage state={state} />
      </div>
      <Field label={t("email")} htmlFor="m-email" error={err("email")}>
        <Input id="m-email" name="email" type="email" defaultValue={state.values?.email ?? ""} required />
      </Field>
      <Field label={t("role")} htmlFor="m-role">
        <Select id="m-role" name="role" defaultValue="manager">
          {(["manager", "staff", "coach", "referee", "owner"] as const).map((r) => (
            <option key={r} value={r}>
              {tRole(r)}
            </option>
          ))}
        </Select>
      </Field>
      <SubmitButton>{t("add")}</SubmitButton>
    </form>
  );
}

/** Añadir una franja de disponibilidad a una pista (varios días a la vez). */
export function CourtWindowForm({ courtId }: { courtId: string }) {
  const t = useTranslations("ClubPanel.availability");
  const tw = useTranslations("Weekdays");
  const [state, action] = useActionState(addCourtWindow, initialFormState);
  const err = useFieldError(state);
  return (
    <form action={action} className="space-y-2" noValidate>
      <input type="hidden" name="courtId" value={courtId} />
      <FormMessage state={state} />
      <fieldset>
        <legend className="text-xs font-semibold text-muted">{t("days")}</legend>
        <div className="mt-1 flex flex-wrap gap-2 text-sm">
          {[1, 2, 3, 4, 5, 6, 7].map((d) => (
            <label key={d} className="flex items-center gap-1">
              <input type="checkbox" name="weekday" value={d} className="h-4 w-4 accent-petrol" />
              {tw(String(d) as "1")}
            </label>
          ))}
        </div>
        {err("weekday") ? <p className="text-xs text-red-700">{t("pickDay")}</p> : null}
      </fieldset>
      <div className="flex flex-wrap items-end gap-2">
        <Field label={t("from")} htmlFor={`aw-from-${courtId}`}>
          <Input id={`aw-from-${courtId}`} name="opensAt" type="time" step={1800} defaultValue="09:00" />
        </Field>
        <Field label={t("to")} htmlFor={`aw-to-${courtId}`} error={err("closesAt")}>
          <Input id={`aw-to-${courtId}`} name="closesAt" type="time" step={1800} defaultValue="14:00" />
        </Field>
        <SubmitButton variant="secondary">{t("add")}</SubmitButton>
      </div>
    </form>
  );
}
