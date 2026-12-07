"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { adminResolveReport, adminSetLevel, adminSetRole, adminSetSuspension } from "@/app/actions/admin";
import { createReport } from "@/app/actions/reports";
import { FormMessage, useFieldError } from "@/components/form-errors";
import { SubmitButton } from "@/components/submit-button";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { initialFormState } from "@/lib/forms";

export function AdminUserActions({
  userId,
  suspended,
  level,
  platformRole,
  canSetRole,
}: {
  userId: string;
  suspended: boolean;
  level: number | null;
  platformRole: string | null;
  canSetRole: boolean;
}) {
  const t = useTranslations("Admin.users");
  const tRole = useTranslations("PlatformRoles");
  const [sState, sAction] = useActionState(adminSetSuspension, initialFormState);
  const [lState, lAction] = useActionState(adminSetLevel, initialFormState);
  const [rState, rAction] = useActionState(adminSetRole, initialFormState);
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <form action={sAction} className="space-y-2 rounded-xl bg-mist p-3">
        <input type="hidden" name="userId" value={userId} />
        <input type="hidden" name="suspend" value={suspended ? "0" : "1"} />
        <FormMessage state={sState} />
        {!suspended ? (
          <Field label={t("reason")} htmlFor={`r-${userId}`}>
            <Input id={`r-${userId}`} name="reason" />
          </Field>
        ) : null}
        <SubmitButton variant="secondary">{suspended ? t("unsuspend") : t("suspend")}</SubmitButton>
      </form>
      <form action={lAction} className="space-y-2 rounded-xl bg-mist p-3">
        <input type="hidden" name="userId" value={userId} />
        <FormMessage state={lState} />
        <Field label={t("setLevel")} htmlFor={`l-${userId}`} hint={t("setLevelHint")}>
          <Input id={`l-${userId}`} name="level" inputMode="decimal" defaultValue={level !== null ? String(level) : ""} />
        </Field>
        <SubmitButton variant="secondary">{t("saveLevel")}</SubmitButton>
      </form>
      {canSetRole ? (
        <form action={rAction} className="space-y-2 rounded-xl bg-mist p-3">
          <input type="hidden" name="userId" value={userId} />
          <FormMessage state={rState} />
          <Field label={t("role")} htmlFor={`pr-${userId}`}>
            <Select id={`pr-${userId}`} name="role" defaultValue={platformRole ?? ""}>
              <option value="">{t("noRole")}</option>
              {(["support", "finance", "super_admin"] as const).map((r) => (
                <option key={r} value={r}>
                  {tRole(r)}
                </option>
              ))}
            </Select>
          </Field>
          <SubmitButton variant="secondary">{t("saveRole")}</SubmitButton>
        </form>
      ) : null}
    </div>
  );
}

export function ResolveReportForm({ reportId, status }: { reportId: string; status: "open" | "resolved" | "dismissed" }) {
  const t = useTranslations("Admin.reports");
  const [state, action] = useActionState(adminResolveReport, initialFormState);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="id" value={reportId} />
      <FormMessage state={state} />
      {status === "open" ? (
        <>
          <Field label={t("note")} htmlFor={`n-${reportId}`}>
            <Input id={`n-${reportId}`} name="note" />
          </Field>
          <div className="flex flex-wrap gap-2">
            <SubmitButton name="status" value="resolved">
              {t("resolve")}
            </SubmitButton>
            <SubmitButton name="status" value="dismissed" variant="secondary">
              {t("dismiss")}
            </SubmitButton>
          </div>
        </>
      ) : (
        <SubmitButton name="status" value="open" variant="secondary">
          {t("reopen")}
        </SubmitButton>
      )}
    </form>
  );
}

export function ReportForm({ kind, targetId }: { kind: string; targetId: string }) {
  const t = useTranslations("Report");
  const [state, action] = useActionState(createReport, initialFormState);
  const err = useFieldError(state);
  if (state.success) return <FormMessage state={state} />;
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="targetId" value={targetId} />
      <FormMessage state={state} />
      <Field label={t("message")} htmlFor="rep-msg" error={err("message")} hint={t("messageHint")}>
        <Textarea id="rep-msg" name="message" rows={5} defaultValue={state.values?.message ?? ""} />
      </Field>
      <SubmitButton>{t("send")}</SubmitButton>
    </form>
  );
}
