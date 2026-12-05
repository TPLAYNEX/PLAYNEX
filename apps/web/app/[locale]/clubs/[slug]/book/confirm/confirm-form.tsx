"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { createBooking } from "@/app/actions/booking";
import { FormMessage } from "@/components/form-errors";
import { SubmitButton } from "@/components/submit-button";
import { initialFormState } from "@/lib/forms";

export function ConfirmBookingForm({ courtId, startsAt, minutes }: { courtId: string; startsAt: string; minutes: number }) {
  const t = useTranslations("Booking");
  const [state, action] = useActionState(createBooking, initialFormState);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="courtId" value={courtId} />
      <input type="hidden" name="startsAt" value={startsAt} />
      <input type="hidden" name="minutes" value={minutes} />
      <FormMessage state={state} />
      <SubmitButton className="w-full" pendingText={t("confirming")}>
        {t("confirm")}
      </SubmitButton>
    </form>
  );
}
