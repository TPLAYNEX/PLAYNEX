import { STROKE_FAMILIES } from "@playnex/core";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { buttonClass } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";

type PageProps = {
  params: Promise<{ locale: string }>;
};

type Stats = Partial<Record<"clubs" | "countries" | "courts" | "players" | "bookings" | "matches" | "tournaments" | "analyses" | "strokes", number>>;

/** Familias de la metodología base («Guía de objetivos tácticos») y nº de golpes de cada una. */
// Familias de golpes de la guía, con sus golpes (la cifra sale de la lista)
const FAMILIES = STROKE_FAMILIES.map((f) => ({ ...f, count: f.strokes.length }));

export default async function HomePage({ params }: PageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Home");
  const ts = await getTranslations("Vision.admin.strokes");

  let stats: Stats = {};
  let signedIn = false;
  try {
    const supabase = await createClient();
    const [{ data }, { data: auth }] = await Promise.all([supabase.rpc("platform_stats"), supabase.auth.getUser()]);
    if (data && typeof data === "object") stats = data as Stats;
    signedIn = Boolean(auth.user);
  } catch {
    stats = {};
  }

  const maxFamily = Math.max(...FAMILIES.map((f) => f.count));

  const features: { key: string; href: string; icon: ReactNode }[] = [
    { key: "bookings", href: "/clubs", icon: <IconCourt /> },
    { key: "play", href: "/play", icon: <IconPlayers /> },
    { key: "competitions", href: "/competitions", icon: <IconTrophy /> },
    { key: "rankings", href: "/rankings", icon: <IconBars /> },
    { key: "clubs", href: "/clubs/new", icon: <IconClub /> },
  ];

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pb-16 sm:px-6">
      {/* Pelota de pádel de fondo en toda la pantalla (ilustración propia) */}
      <div className="pointer-events-none fixed inset-0 -z-10" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element -- ilustración propia en SVG */}
        <img src="/images/padel-ball.svg" alt="" className="h-full w-full object-cover opacity-70" />
        <div className="absolute inset-0 bg-gradient-to-b from-paper/10 via-paper/40 to-paper/80" />
      </div>
      {/* Portada */}
      <section className="relative mt-6 overflow-hidden rounded-3xl border border-brand/25 bg-surface/60 backdrop-blur-sm">
        <CourtArt className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.22]" />
        <div className="relative grid items-center gap-8 p-6 sm:p-10 lg:grid-cols-[1.15fr_1fr] lg:p-14">
          <div className="flex flex-col gap-5">
            <span className="self-start rounded-full bg-brand/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-petrol ring-1 ring-brand/30">
              {t("badge")}
            </span>
            <h1 className="text-4xl font-extrabold leading-[1.04] tracking-tight text-petrol sm:text-6xl">
              {/* «inline-block»: el recuadro ocupa su propio espacio en la línea y no tapa la línea de arriba */}
              {t.rich("title", { hl: (chunks) => <span className="mt-2 inline-block rounded-xl bg-brand px-3 py-1 leading-[1.1] text-brand-ink">{chunks}</span> })}
            </h1>
            <div className="flex flex-wrap gap-3">
              {/* Con la cuenta ya creada no se vuelve a ofrecer crearla */}
              {signedIn ? (
                <Link href="/clubs" className={buttonClass.brand} data-testid="home-cta-book">
                  {t("ctaBook")}
                </Link>
              ) : (
                <Link href="/signup" className={buttonClass.brand} data-testid="home-cta-signup">
                  {t("ctaPlayer")}
                </Link>
              )}
              <Link href="/vision" className="inline-flex items-center justify-center rounded-xl border border-ink/30 px-4 py-2.5 text-sm font-bold transition hover:border-petrol hover:text-petrol">
                {t("ctaVision")}
              </Link>
            </div>
          </div>
          <div className="rounded-2xl border border-brand/20 bg-paper/70 p-4 backdrop-blur">
            <CourtDiagram />
          </div>
        </div>
      </section>

      {/* GNOHUB Vision, destacado: análisis de golpes por vídeo */}
      <Link
        href="/vision"
        data-testid="home-vision-highlight"
        className="group relative overflow-hidden rounded-3xl bg-petrol p-6 text-paper shadow-xl ring-2 ring-brand transition hover:-translate-y-0.5 sm:p-10"
      >
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-brand/30 blur-2xl" aria-hidden="true" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-4">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-brand text-brand-ink">
              <IconCamera />
            </span>
            <div className="flex flex-col gap-2">
              <span className="self-start rounded-full bg-brand px-3 py-1 text-xs font-black uppercase tracking-wider text-brand-ink">{t("visionHighlight.badge")}</span>
              <span className="text-2xl font-extrabold leading-tight sm:text-3xl" style={{ fontFamily: "var(--font-display)" }}>
                {t("features.vision.title")}
              </span>
              <span className="max-w-2xl text-sm leading-relaxed text-paper/85 sm:text-base">{t("features.vision.text")}</span>
              <ul className="flex flex-wrap gap-1.5">
                {t("features.vision.tags")
                  .split("|")
                  .map((tag) => (
                    <li key={tag} className="rounded-full bg-paper/15 px-2.5 py-1 text-xs font-semibold text-paper ring-1 ring-paper/25">
                      {tag}
                    </li>
                  ))}
              </ul>
            </div>
          </div>
          <span className="shrink-0 self-start rounded-xl bg-brand px-5 py-3 text-sm font-black text-brand-ink transition group-hover:opacity-90 sm:self-center">
            {t("visionHighlight.cta")}
          </span>
        </div>
      </Link>

      {/* Todo lo que hay dentro */}
      <section aria-labelledby="features-title">
        <h2 id="features-title" className="px-1 text-2xl font-extrabold tracking-tight sm:text-3xl">
          {t("featuresTitle")}
        </h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((f) => (
            <Link
              key={f.key}
              href={f.href}
              className="group flex flex-col gap-3 rounded-2xl border border-brand/15 bg-surface p-6 transition hover:-translate-y-0.5 hover:border-brand/50"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand/10 text-petrol ring-1 ring-brand/25">{f.icon}</span>
              <span className="text-lg font-bold" style={{ fontFamily: "var(--font-display)" }}>
                {t(`features.${f.key}.title`)}
              </span>
              <span className="text-sm leading-relaxed text-muted">{t(`features.${f.key}.text`)}</span>
              <ul className="mt-1 flex flex-wrap gap-1.5">
                {t(`features.${f.key}.tags`)
                  .split("|")
                  .map((tag) => (
                    <li key={tag} className="rounded-full bg-paper px-2.5 py-1 text-xs font-semibold text-ink/80 ring-1 ring-ink/10">
                      {tag}
                    </li>
                  ))}
              </ul>
            </Link>
          ))}
        </div>
      </section>

      {/* GNOHUB Vision: metodología base */}
      <section aria-label="GNOHUB Vision" className="grid gap-6 rounded-3xl border border-brand/20 bg-surface p-6 sm:p-10 lg:grid-cols-2">
        <div className="flex flex-col gap-4">
          <span className="text-sm font-bold uppercase tracking-wider text-petrol">GNOHUB Vision</span>
          <h2 className="text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">{t("visionTitle")}</h2>
          <ol className="mt-2 flex flex-col gap-3">
            {(["1", "2", "3"] as const).map((n) => (
              <li key={n} className="flex gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand text-sm font-black text-brand-ink">{n}</span>
                <span className="text-sm leading-relaxed">
                  <strong className="block">{t(`visionSteps.${n}.title`)}</strong>
                  <span className="text-muted">{t(`visionSteps.${n}.text`)}</span>
                </span>
              </li>
            ))}
          </ol>
          <Link href="/vision" className={`${buttonClass.primary} mt-2 self-start`}>
            {t("visionCta")}
          </Link>
        </div>
        <div className="rounded-2xl bg-paper p-5 ring-1 ring-brand/15">
          <ul className="flex flex-col gap-3" data-testid="home-families">
            {FAMILIES.map((f) => (
              <li key={f.key}>
                <details className="group">
                  <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden" data-testid={`family-${f.key}`}>
                    <div className="flex items-baseline justify-between gap-2 text-sm">
                      <span className="font-semibold">
                        <span className="mr-1 inline-block text-brand transition-transform group-open:rotate-90" aria-hidden="true">
                          ▸
                        </span>
                        {t(`families.${f.key}` as "families.serve")}
                      </span>
                      <span className="text-muted">{t("strokeCount", { n: f.count })}</span>
                    </div>
                    <div className="mt-1 h-2 rounded-full bg-ink/10">
                      <div className="h-2 rounded-full bg-brand" style={{ width: `${Math.max(8, (f.count / maxFamily) * 100)}%` }} />
                    </div>
                  </summary>
                  <ul className="mt-2 flex flex-wrap gap-1.5 pl-4">
                    {f.strokes.map((s) => (
                      <li key={s} className="rounded-full bg-mist px-2.5 py-1 text-xs font-semibold">
                        {ts(s as "saque")}
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Clubes */}
      <section className="flex flex-col items-start justify-between gap-5 rounded-3xl bg-brand p-6 text-brand-ink sm:flex-row sm:items-center sm:p-10">
        <div className="max-w-2xl">
          <h2 className="text-2xl font-extrabold leading-tight sm:text-3xl">{t("clubCtaTitle")}</h2>
          <p className="mt-2">{t("clubCtaText")}</p>
        </div>
        <Link href="/clubs/new" className="shrink-0 rounded-xl bg-brand-ink px-5 py-3 text-sm font-bold text-brand transition hover:opacity-90">
          {t("ctaClub")}
        </Link>
      </section>
    </main>
  );
}

/* ——— Ilustraciones propias (SVG) ——— */

/** Líneas de pista de fondo, el motivo del diseño F. */
function CourtArt({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 400 300" preserveAspectRatio="none" className={className}>
      <rect x="20" y="20" width="360" height="260" fill="none" stroke="var(--color-brand)" strokeWidth="1.5" />
      <path d="M200 20V280M20 150H380M80 20V280M320 20V280" stroke="var(--color-brand)" strokeWidth="1" />
    </svg>
  );
}

/** Pista de pádel vista desde arriba (20 × 10 m) con una jugada de ejemplo. */
function CourtDiagram() {
  return (
    <svg viewBox="0 0 220 120" role="img" aria-label="Pista de pádel" className="h-auto w-full">
      <rect x="10" y="10" width="200" height="100" rx="4" fill="rgb(62 240 176 / 0.06)" stroke="var(--color-brand)" strokeWidth="1.5" />
      {/* Red */}
      <path d="M110 6V114" stroke="var(--color-ink)" strokeWidth="2" strokeDasharray="2 2" />
      {/* Líneas de saque (a 6,95 m de la red) y central */}
      <path d="M40.5 10V110M179.5 10V110M40.5 60H179.5" stroke="var(--color-brand)" strokeWidth="1" opacity="0.8" />
      {/* Jugadores */}
      <circle cx="28" cy="35" r="5" fill="var(--color-ink)" />
      <circle cx="70" cy="82" r="5" fill="var(--color-ink)" />
      <circle cx="150" cy="38" r="5" fill="var(--color-brand)" />
      <circle cx="152" cy="84" r="5" fill="var(--color-brand)" />
      {/* Trayectoria de un globo */}
      <path d="M70 82 Q 125 10 190 30" fill="none" stroke="var(--color-brand)" strokeWidth="1.5" strokeDasharray="4 3" />
      <circle cx="190" cy="30" r="3" fill="var(--color-brand)" />
    </svg>
  );
}

const ic = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;
function IconCourt() {
  return (
    <svg {...ic} aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M12 5v14M3 12h18" /></svg>
  );
}
function IconPlayers() {
  return (
    <svg {...ic} aria-hidden="true"><circle cx="8" cy="8" r="3" /><circle cx="16" cy="8" r="3" /><path d="M2 20c1-4 3.5-6 6-6s5 2 6 6M14 14c2.5 0 5 2 6 6" /></svg>
  );
}
function IconTrophy() {
  return (
    <svg {...ic} aria-hidden="true"><path d="M7 4h10v4a5 5 0 0 1-10 0z" /><path d="M12 13v4M8 21h8M17 6h3a3 3 0 0 1-3 4M7 6H4a3 3 0 0 0 3 4" /></svg>
  );
}
function IconBars() {
  return (
    <svg {...ic} aria-hidden="true"><path d="M4 20h16M7 20v-6M12 20V8M17 20v-9" /></svg>
  );
}
function IconCamera() {
  return (
    <svg {...ic} aria-hidden="true"><path d="M3 8a2 2 0 0 1 2-2h2l2-2h6l2 2h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><circle cx="12" cy="13" r="4" /></svg>
  );
}
function IconClub() {
  return (
    <svg {...ic} aria-hidden="true"><path d="M3 21h18M5 21V9l7-5 7 5v12M9 21v-6h6v6" /></svg>
  );
}
