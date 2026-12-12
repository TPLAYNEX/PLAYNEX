"use client";

import { useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { addTournamentSlot, addTutorial, notifyTournament, sendTeamTask, setTournamentImage } from "@/app/actions/team";
import { FormMessage, useFieldError } from "@/components/form-errors";
import { SubmitButton } from "@/components/submit-button";
import { Alert, buttonClass, Field, Input, Select, Textarea } from "@/components/ui";
import { initialFormState } from "@/lib/forms";
import { createClient } from "@/lib/supabase/client";

type Recipient = { user_id: string; name: string; source: "member" | "student" };

/** Formulario del entrenador: tarea técnica o táctica para una persona del equipo. */
export function TeamTaskForm({ organizationId, recipients }: { organizationId: string; recipients: Recipient[] }) {
  const t = useTranslations("Team");
  const [state, action] = useActionState(sendTeamTask, initialFormState);
  const err = useFieldError(state);
  const v = state.values ?? {};
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="organizationId" value={organizationId} />
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("assignee")} htmlFor="task-assignee" error={err("assignee")}>
          <Select id="task-assignee" name="assigneeId" defaultValue={v.assigneeId ?? ""}>
            <option value="">{t("choose")}</option>
            {recipients.map((r) => (
              <option key={r.user_id} value={r.user_id}>
                {r.name} · {t(r.source)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("kind")} htmlFor="task-kind" error={err("kind")}>
          <Select id="task-kind" name="kind" defaultValue={v.kind ?? "technical"}>
            <option value="technical">{t("technical")}</option>
            <option value="tactical">{t("tactical")}</option>
          </Select>
        </Field>
      </div>
      <Field label={t("taskTitle")} htmlFor="task-title" error={err("title")}>
        <Input id="task-title" name="title" maxLength={120} defaultValue={v.title} placeholder={t("titlePlaceholder")} />
      </Field>
      <Field label={t("taskBody")} htmlFor="task-body" error={err("body")}>
        <Textarea id="task-body" name="body" rows={4} maxLength={2000} defaultValue={v.body} />
      </Field>
      <Field label={t("dueOn")} htmlFor="task-due" error={err("date")}>
        <Input id="task-due" name="dueOn" type="date" defaultValue={v.dueOn} />
      </Field>
      <SubmitButton>{t("send")}</SubmitButton>
    </form>
  );
}

/** Tramos horarios del torneo (la pareja elige en cuáles puede jugar al apuntarse). */
export function TournamentSlotForm({ tournamentId, timeZone, defaultDate }: { tournamentId: string; timeZone: string; defaultDate: string }) {
  const t = useTranslations("TournamentAdmin");
  const [state, action] = useActionState(addTournamentSlot, initialFormState);
  const err = useFieldError(state);
  return (
    <form action={action} className="space-y-3" noValidate>
      <input type="hidden" name="tournamentId" value={tournamentId} />
      <input type="hidden" name="timeZone" value={timeZone} />
      <FormMessage state={state} />
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label={t("date")} htmlFor="slot-date" error={err("date")}>
          <Input id="slot-date" name="date" type="date" defaultValue={defaultDate} />
        </Field>
        <Field label={t("from")} htmlFor="slot-from">
          <Input id="slot-from" name="from" type="time" step={900} defaultValue="17:00" />
        </Field>
        <Field label={t("to")} htmlFor="slot-to" error={err("time")}>
          <Input id="slot-to" name="to" type="time" step={900} defaultValue="21:00" />
        </Field>
        <Field label={t("label")} htmlFor="slot-label">
          <Input id="slot-label" name="label" maxLength={60} placeholder={t("labelPlaceholder")} />
        </Field>
      </div>
      <SubmitButton variant="secondary">{t("addSlot")}</SubmitButton>
    </form>
  );
}

/** Imagen del torneo (opcional): se sube a la carpeta del club. */
export function TournamentImageForm({ tournamentId, organizationId, hasImage }: { tournamentId: string; organizationId: string; hasImage: boolean }) {
  const t = useTranslations("TournamentAdmin");
  const [status, setStatus] = useState<"idle" | "busy" | "done" | "error" | "tooBig">("idle");
  async function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) return setStatus("tooBig");
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    setStatus("busy");
    const path = `${organizationId}/${crypto.randomUUID()}.${ext}`;
    const { error } = await createClient().storage.from("tournament-images").upload(path, file, { contentType: file.type });
    if (error) return setStatus("error");
    const res = await setTournamentImage(tournamentId, path);
    setStatus(res.ok ? "done" : "error");
  }
  return (
    <div className="space-y-2">
      <label className={`${buttonClass.secondary} cursor-pointer`}>
        {hasImage ? t("changeImage") : t("uploadImage")}
        <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
      </label>
      {hasImage ? (
        <button type="button" className="ml-3 text-sm font-semibold text-red-700 hover:underline" onClick={async () => setStatus((await setTournamentImage(tournamentId, null)).ok ? "done" : "error")}>
          {t("removeImage")}
        </button>
      ) : null}
      {status === "busy" ? <p className="text-sm text-muted">{t("uploading")}</p> : null}
      {status === "done" ? <Alert tone="success">{t("imageSaved")}</Alert> : null}
      {status === "error" ? <Alert tone="error">{t("imageError")}</Alert> : null}
      {status === "tooBig" ? <Alert tone="error">{t("imageTooBig")}</Alert> : null}
    </div>
  );
}

/** Avisos en la app a los jugadores del club o a los de clubes cercanos (100 km). */
export function TournamentNotifyForm({ tournamentId }: { tournamentId: string }) {
  const t = useTranslations("TournamentAdmin");
  const [state, action] = useActionState(notifyTournament, initialFormState);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="tournamentId" value={tournamentId} />
      <FormMessage state={state} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" name="audience" value="club" className={buttonClass.secondary}>
          {t("notifyClub")}
        </button>
        <button type="submit" name="audience" value="nearby" className={buttonClass.secondary}>
          {t("notifyNearby")}
        </button>
      </div>
      <p className="text-xs text-muted">{t("notifyHelp")}</p>
    </form>
  );
}

/** Subir un vídeo de tutorial para un golpe (perfiles de pago). */
export function TutorialUpload({ userId, stroke }: { userId: string; stroke: string }) {
  const t = useTranslations("Tutorials");
  const [title, setTitle] = useState("");
  const [status, setStatus] = useState<"idle" | "busy" | "done" | "error" | "tooBig" | "noTitle">("idle");
  async function onFile(file: File | undefined) {
    if (!file) return;
    if (title.trim().length < 2) return setStatus("noTitle");
    if (file.size > 200 * 1024 * 1024) return setStatus("tooBig");
    const ext = file.type === "video/quicktime" ? "mov" : file.type === "video/webm" ? "webm" : "mp4";
    setStatus("busy");
    const path = `${userId}/${crypto.randomUUID()}.${ext}`;
    const { error } = await createClient().storage.from("vision-tutorials").upload(path, file, { contentType: file.type || "video/mp4" });
    if (error) return setStatus("error");
    const res = await addTutorial({ stroke, title, path });
    setStatus(res.ok ? "done" : "error");
    if (res.ok) setTitle("");
  }
  return (
    <div className="space-y-2 rounded-xl bg-mist p-3">
      <Field label={t("videoTitle")} htmlFor={`tut-${stroke}`}>
        <Input id={`tut-${stroke}`} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <label className={`${buttonClass.primary} cursor-pointer`}>
        {t("upload")}
        <input type="file" accept="video/mp4,video/quicktime,video/webm" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
      </label>
      {status === "busy" ? <p className="text-sm text-muted">{t("uploading")}</p> : null}
      {status === "done" ? <Alert tone="success">{t("saved")}</Alert> : null}
      {status === "error" ? <Alert tone="error">{t("error")}</Alert> : null}
      {status === "tooBig" ? <Alert tone="error">{t("tooBig")}</Alert> : null}
      {status === "noTitle" ? <Alert tone="error">{t("noTitle")}</Alert> : null}
    </div>
  );
}
