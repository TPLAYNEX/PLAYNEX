"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { setAvatar } from "@/app/actions/account";
import { useRouter } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/client";

/**
 * Foto de perfil OPCIONAL: se elige del móvil u ordenador, se recorta en cuadrado y se reduce a
 * 512 px en el propio navegador (menos datos y sin información de ubicación de la foto original),
 * y se sube a la carpeta del jugador. Se puede cambiar o quitar cuando quiera.
 */
export function AvatarUpload({ userId, url, initials }: { userId: string; url: string | null; initials: string }) {
  const t = useTranslations("Profile.avatar");
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const square = async (file: File): Promise<Blob> => {
    const bmp = await createImageBitmap(file);
    const side = Math.min(bmp.width, bmp.height);
    const size = Math.min(512, side);
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    canvas.getContext("2d")!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
    bmp.close();
    return await new Promise<Blob>((ok, ko) => canvas.toBlob((b) => (b ? ok(b) : ko(new Error("blob"))), "image/jpeg", 0.85));
  };

  const upload = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      if (!file.type.startsWith("image/")) throw new Error("type");
      const blob = await square(file);
      const path = `${userId}/foto-${crypto.randomUUID()}.jpg`;
      const { error: upErr } = await createClient().storage.from("avatars").upload(path, blob, { contentType: "image/jpeg", upsert: false });
      if (upErr) throw upErr;
      const r = await setAvatar(path);
      if (!r.ok) throw new Error("save");
      router.refresh();
    } catch {
      setError(t("error"));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  const remove = async () => {
    setBusy(true);
    setError(null);
    const r = await setAvatar(null);
    if (!r.ok) setError(t("error"));
    router.refresh();
    setBusy(false);
  };

  return (
    <div className="flex flex-wrap items-center gap-4" data-testid="avatar-upload">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- foto del propio jugador en el almacén público
        <img src={url} alt={t("alt")} className="h-20 w-20 rounded-full object-cover ring-2 ring-brand/40" />
      ) : (
        <span className="flex h-20 w-20 items-center justify-center rounded-full bg-brand/15 text-2xl font-black text-petrol ring-2 ring-brand/30" aria-hidden="true">
          {initials}
        </span>
      )}
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted">{t("hint")}</p>
        <div className="flex flex-wrap gap-2">
          <label className="inline-flex cursor-pointer items-center justify-center rounded-xl bg-petrol px-4 py-2 text-sm font-bold text-paper transition hover:opacity-90">
            {busy ? t("busy") : url ? t("change") : t("add")}
            <input
              ref={input}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void upload(f);
              }}
            />
          </label>
          {url ? (
            <button type="button" onClick={remove} disabled={busy} className="rounded-xl border border-ink/20 px-4 py-2 text-sm font-bold">
              {t("remove")}
            </button>
          ) : null}
        </div>
        {error ? (
          <p className="text-sm text-red-700" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
