"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { addPlayerMethodology } from "@/app/actions/vision";
import { buttonClass, Field, Input, Textarea } from "@/components/ui";
import { useRouter } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/client";

const EXT: Record<string, string> = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
};

/** El entrenador sube metodología personalizada (texto y, si quiere, un archivo) a su jugador. */
export function CoachMethodologyForm({ playerId }: { playerId: string }) {
  const t = useTranslations("Vision.coach");
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const id = `cm-${playerId}`;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (title.trim().length < 2) return setMsg({ ok: false, text: t("titleRequired") });
    setBusy(true);
    let filePath: string | null = null;
    if (file) {
      const ext = EXT[file.type];
      if (!ext) {
        setBusy(false);
        return setMsg({ ok: false, text: t("badFile") });
      }
      filePath = `${playerId}/${crypto.randomUUID()}.${ext}`;
      const { error } = await createClient().storage.from("vision-methodology").upload(filePath, file, { contentType: file.type });
      if (error) {
        setBusy(false);
        return setMsg({ ok: false, text: t("uploadFailed") });
      }
    }
    const res = await addPlayerMethodology({ playerId, title, body, filePath, fileName: file?.name ?? null });
    setBusy(false);
    if (res.success) {
      setTitle("");
      setBody("");
      setFile(null);
      setMsg({ ok: true, text: t("saved") });
      router.refresh();
    } else setMsg({ ok: false, text: t("failed") });
  };

  return (
    <form onSubmit={submit} className="grid gap-3" noValidate>
      {msg ? <p className={msg.ok ? "text-sm text-green-800" : "text-sm text-red-800"} role="status">{msg.text}</p> : null}
      <Field label={t("titleField")} htmlFor={`${id}-title`}>
        <Input id={`${id}-title`} value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label={t("bodyField")} htmlFor={`${id}-body`}>
        <Textarea id={`${id}-body`} rows={6} value={body} maxLength={20000} onChange={(e) => setBody(e.target.value)} />
      </Field>
      <Field label={t("fileField")} htmlFor={`${id}-file`} hint={t("fileHint")}>
        <input id={`${id}-file`} type="file" accept=".pdf,image/*,video/mp4,video/quicktime" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block text-sm" />
      </Field>
      <div>
        <button type="submit" className={buttonClass.primary} disabled={busy}>
          {busy ? t("saving") : t("add")}
        </button>
      </div>
    </form>
  );
}
