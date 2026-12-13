import { STROKE_CATEGORIES } from "@playnex/core";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { deleteTutorial } from "@/app/actions/team";
import { TutorialUpload } from "@/components/team-forms";
import { Alert } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/auth";
import { strokeGuides } from "@/lib/vision";

type Tutorial = { id: string; owner_id: string; stroke: string; title: string; video_path: string; created_at: string };

/** Tutoriales en vídeo por golpe. Solo perfiles de pago (Pro, entrenadores y clubes). */
export default async function TutorialsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { supabase, user } = await requireUser(locale, "/vision/tutorials");
  const t = await getTranslations("Tutorials");
  const tc = await getTranslations("Vision.categories");
  const { data: acc } = await supabase.rpc("vision_my_account");
  const paid = Boolean(((acc ?? []) as { unlimited: boolean }[])[0]?.unlimited);

  if (!paid) {
    return (
      <main className="mx-auto w-full max-w-3xl px-6 py-10">
        <h1 className="text-3xl font-black tracking-tight text-petrol">{t("title")}</h1>
        <div className="mt-6">
          <Alert>{t("paidOnly")}</Alert>
        </div>
        <Link href="/vision" className="mt-4 inline-block text-sm font-semibold text-petrol hover:underline">← Vision</Link>
      </main>
    );
  }

  const [guides, { data }] = await Promise.all([
    strokeGuides(supabase),
    supabase.from("vision_tutorials").select("id, owner_id, stroke, title, video_path, created_at").order("created_at", { ascending: false }),
  ]);
  const tutorials = (data ?? []) as Tutorial[];
  const urls = new Map<string, string>();
  if (tutorials.length) {
    const { data: signed } = await supabase.storage.from("vision-tutorials").createSignedUrls(tutorials.map((x) => x.video_path), 3600);
    for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }
  const active = guides.filter((g) => g.active);

  return (
    <main className="mx-auto w-full max-w-4xl px-6 py-10">
      <Link href="/vision" className="text-sm font-semibold text-muted hover:text-ink">← Vision</Link>
      <h1 className="mt-2 text-3xl font-black tracking-tight text-petrol">{t("title")}</h1>
      <p className="mt-1 text-muted">{t("subtitle")}</p>
      {STROKE_CATEGORIES.map((cat) => (
        <section key={cat} className="mt-8">
          <h2 className="text-xl font-black">{tc(cat)}</h2>
          <div className="mt-3 space-y-2">
            {active.filter((g) => g.category === cat).map((g) => {
              const list = tutorials.filter((x) => x.stroke === g.stroke);
              return (
                <div key={g.stroke} className="rounded-2xl border border-ink/10 bg-surface shadow-sm">
                  <details data-testid={`tutorial-${g.stroke}`}>
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 font-semibold">
                      <span>{g.name}</span>
                      <span className="text-sm text-muted">{t("count", { n: list.length })}</span>
                    </summary>
                    <div className="space-y-4 px-4 pb-4">
                      {list.map((x) => (
                        <div key={x.id}>
                          <p className="text-sm font-semibold">{x.title}{x.owner_id !== user.id ? <span className="font-normal text-muted"> · {t("fromCoach")}</span> : null}</p>
                          {urls.get(x.video_path) ? <video src={urls.get(x.video_path)} controls playsInline preload="metadata" className="mt-1 w-full rounded-xl bg-black" /> : null}
                          {x.owner_id === user.id ? (
                            <form action={deleteTutorial} className="mt-1">
                              <input type="hidden" name="id" value={x.id} />
                              <button type="submit" className="text-sm font-semibold text-red-700 hover:underline">{t("delete")}</button>
                            </form>
                          ) : null}
                        </div>
                      ))}
                      <TutorialUpload userId={user.id} stroke={g.stroke} />
                    </div>
                  </details>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </main>
  );
}
