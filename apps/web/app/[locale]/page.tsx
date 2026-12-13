import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { buttonClass } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";

type PageProps = {
  params: Promise<{ locale: string }>;
};

type Stats = Partial<Record<"clubs" | "countries" | "courts" | "players" | "bookings" | "matches" | "tournaments" | "analyses" | "strokes", number>>;

/** Las cifras en directo solo se enseñan cuando ya son significativas. */
const LIVE_MIN = 10;

/** Familias de la metodología base («Guía de objetivos tácticos») y nº de golpes de cada una. */
const FAMILIES = [
  { key: "serve", count: 1 },
  { key: "baseline", count: 10 },
  { key: "lobs", count: 6 },
  { key: "volleys", count: 10 },
  { key: "dropShot", count: 1 },
  { key: "overheads", count: 4 },
  { key: "smashes", count: 4 },
] as const;

export default async function HomePage({ params }: PageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Home");

  let stats: Stats = {};
  try {
    const supabase = await createClient();
    const { data } = await supabase.rpc("platform_stats");
    if (data && typeof data === "object") stats = data as Stats;
  } catch {
    stats = {};
  }

  const strokes = stats.strokes && stats.strokes > 0 ? stats.strokes : FAMILIES.reduce((s, f) => s + f.count, 0);
  const live = (["clubs", "courts", "players", "matches", "tournaments", "analyses"] as const)
    .map((k) => ({ k, n: stats[k] ?? 0 }))
    .filter((x) => x.n >= LIVE_MIN);
  const maxFamily = Math.max(...FAMILIES.map((f) => f.count));

  const facts = [
    { value: String(strokes), label: t("facts.strokes") },
    { value: String(FAMILIES.length), label: t("facts.families") },
    { value: "4", label: t("facts.rankings") },
    { value: "3", label: t("facts.views") },
    { value: "100 km", label: t("facts.radius") },
  ];

  const features: { key: string; href: string; icon: ReactNode }[] = [
    { key: "bookings", href: "/clubs", icon: <IconCourt /> },
    { key: "play", href: "/play", icon: <IconPlayers /> },
    { key: "competitions", href: "/competitions", icon: <IconTrophy /> },
    { key: "rankings", href: "/rankings", icon: <IconBars /> },
    { key: "vision", href: "/vision", icon: <IconCamera /> },
    { key: "clubs", href: "/clubs/new", icon: <IconClub /> },
  ];

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pb-16 sm:px-6">
      {/* Portada */}
      <section className="relative mt-6 overflow-hidden rounded-3xl border border-brand/20 bg-surface">
        <CourtArt className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.22]" />
        <div className="relative grid items-center gap-8 p-6 sm:p-10 lg:grid-cols-[1.15fr_1fr] lg:p-14">
          <div className="flex flex-col gap-5">
            <span className="self-start rounded-full bg-brand/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-petrol ring-1 ring-brand/30">
              {t("badge")}
            </span>
            <h1 className="text-4xl font-extrabold leading-[1.04] tracking-tight sm:text-6xl">{t("title")}</h1>
            <p className="max-w-xl text-lg text-muted">{t("subtitle")}</p>
            <div className="flex flex-wrap gap-3">
              <Link href="/signup" className={buttonClass.brand}>
                {t("ctaPlayer")}
              </Link>
              <Link href="/vision" className="inline-flex items-center justify-center rounded-xl border border-ink/30 px-4 py-2.5 text-sm font-bold transition hover:border-petrol hover:text-petrol">
                {t("ctaVision")}
              </Link>
            </div>
          </div>
          <div className="rounded-2xl border border-brand/20 bg-paper/70 p-4 backdrop-blur">
            <CourtDiagram />
            <p className="mt-3 text-center text-xs text-muted">{t("courtCaption")}</p>
          </div>
        </div>
      </section>

      {/* Lo que contiene */}
      <section aria-labelledby="facts-title" className="rounded-3xl border border-brand/20 bg-surface p-6 sm:p-8">
        <h2 id="facts-title" className="text-sm font-bold uppercase tracking-wider text-muted">
          {t("factsTitle")}
        </h2>
        <dl className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {facts.map((f) => (
            <div key={f.label} className="rounded-2xl bg-paper p-4 ring-1 ring-brand/15">
              <dt className="sr-only">{f.label}</dt>
              <dd>
                <span className="block text-3xl font-extrabold text-petrol sm:text-4xl" style={{ fontFamily: "var(--font-display)" }}>
                  {f.value}
                </span>
                <span className="mt-1 block text-sm text-muted">{f.label}</span>
              </dd>
            </div>
          ))}
        </dl>
        {live.length ? (
          <div className="mt-6 border-t border-ink/10 pt-5">
            <p className="text-sm font-bold uppercase tracking-wider text-muted">{t("liveTitle")}</p>
            <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-3">
              {live.map((x) => (
                <div key={x.k} className="flex items-baseline gap-2">
                  <dd className="text-2xl font-extrabold">{x.n.toLocaleString(locale)}</dd>
                  <dt className="text-sm text-muted">{t(`live.${x.k}`)}</dt>
                </div>
              ))}
            </dl>
          </div>
        ) : null}
      </section>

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

      {/* PLAYNEX Vision: metodología base */}
      <section aria-labelledby="vision-title" className="grid gap-6 rounded-3xl border border-brand/20 bg-surface p-6 sm:p-10 lg:grid-cols-2">
        <div className="flex flex-col gap-4">
          <span className="text-sm font-bold uppercase tracking-wider text-petrol">PLAYNEX Vision</span>
          <h2 id="vision-title" className="text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">
            {t("visionTitle")}
          </h2>
          <p className="text-muted">{t("visionText", { strokes })}</p>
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
          <p className="text-sm font-bold">{t("familiesTitle")}</p>
          <p className="text-xs text-muted">{t("familiesHint")}</p>
          <ul className="mt-4 flex flex-col gap-3" data-testid="home-families">
            {FAMILIES.map((f) => (
              <li key={f.key}>
                <div className="flex items-baseline justify-between text-sm">
                  <span className="font-semibold">{t(`families.${f.key}`)}</span>
                  <span className="text-muted">{t("strokeCount", { n: f.count })}</span>
                </div>
                <div className="mt-1 h-2 rounded-full bg-ink/10">
                  <div className="h-2 rounded-full bg-brand" style={{ width: `${Math.max(8, (f.count / maxFamily) * 100)}%` }} />
                </div>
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
