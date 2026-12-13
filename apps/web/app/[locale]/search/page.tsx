import { getTranslations, setRequestLocale } from "next-intl/server";
import { SearchBox } from "@/components/search-box";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ q?: string }>;
};

type Hit = { href: string; title: string; detail?: string };

/** Apartados de la web con palabras que los encuentran. */
const SECTIONS: { key: string; href: string; words: string }[] = [
  { key: "play", href: "/play", words: "jugar partido partidos abiertos nivel play match" },
  { key: "bookings", href: "/clubs", words: "reservas reservar pista pistas club clubes horas booking court" },
  { key: "competitions", href: "/competitions", words: "competicion competición torneo torneos liga ligas tournament league" },
  { key: "rankings", href: "/rankings", words: "ranking clasificacion clasificación puntos nivel posicion" },
  { key: "americanos", href: "/americanos", words: "americano americanos" },
  { key: "vision", href: "/vision", words: "vision visión analisis análisis golpe golpes video vídeo tecnica técnica aprender" },
  { key: "newAnalysis", href: "/vision/new", words: "nuevo analisis análisis subir video vídeo grabar" },
  { key: "registerClub", href: "/clubs/new", words: "registrar club alta academia" },
  { key: "account", href: "/account", words: "mi cuenta perfil datos contraseña reservas competiciones tareas avisos" },
];

/** Quita signos que romperían la búsqueda. */
const clean = (s: string) => s.replace(/[%_,().*\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export default async function SearchPage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Search");
  const tn = await getTranslations("Search.sections");
  const raw = (await searchParams).q ?? "";
  const q = clean(raw);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const groups: { key: string; hits: Hit[] }[] = [];
  if (q.length >= 2) {
    const like = `%${q}%`;
    const nq = norm(q);
    const sections = SECTIONS.filter((s) => norm(`${tn(s.key)} ${s.words}`).includes(nq)).map((s) => ({ href: s.href, title: tn(s.key) }));

    const [clubs, venues, tournaments, players, strokes, knowledge] = await Promise.all([
      supabase.from("organizations").select("name, slug").eq("status", "active").ilike("name", like).limit(8),
      supabase.from("venues").select("city, organizations!inner(name, slug, status)").ilike("city", like).eq("organizations.status", "active").limit(8),
      supabase.from("tournaments").select("id, name, starts_on").neq("status", "draft").neq("status", "cancelled").ilike("name", like).limit(8),
      user ? supabase.rpc("search_players", { p_q: q }) : Promise.resolve({ data: [] }),
      user ? supabase.from("vision_stroke_guides").select("stroke, name").eq("active", true).ilike("name", like).order("sort").limit(8) : Promise.resolve({ data: [] }),
      user
        ? supabase.from("vision_knowledge").select("slug, title, body").eq("status", "validated").or(`title.ilike.${like},body.ilike.${like}`).limit(6)
        : Promise.resolve({ data: [] }),
    ]);

    const clubHits = new Map<string, Hit>();
    for (const c of (clubs.data ?? []) as { name: string; slug: string }[]) clubHits.set(c.slug, { href: `/clubs/${c.slug}`, title: c.name });
    for (const v of (venues.data ?? []) as unknown as { city: string; organizations: { name: string; slug: string } }[]) {
      if (!clubHits.has(v.organizations.slug)) clubHits.set(v.organizations.slug, { href: `/clubs/${v.organizations.slug}`, title: v.organizations.name, detail: v.city });
    }
    const df = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
    groups.push(
      { key: "sections", hits: sections },
      { key: "clubs", hits: [...clubHits.values()] },
      {
        key: "tournaments",
        hits: ((tournaments.data ?? []) as { id: string; name: string; starts_on: string | null }[]).map((x) => ({
          href: `/tournaments/${x.id}`,
          title: x.name,
          detail: x.starts_on ? df.format(new Date(`${x.starts_on}T12:00:00Z`)) : undefined,
        })),
      },
      {
        key: "players",
        hits: ((players.data ?? []) as { user_id: string; name: string; username: string }[]).map((p) => ({
          href: `/players/${p.user_id}`,
          title: p.name,
          detail: `@${p.username}`,
        })),
      },
      {
        key: "strokes",
        hits: ((strokes.data ?? []) as { stroke: string; name: string }[]).map((s) => ({ href: "/vision/new", title: s.name, detail: t("strokeDetail") })),
      },
      {
        key: "knowledge",
        hits: ((knowledge.data ?? []) as { slug: string; title: string; body: string }[]).map((k) => ({
          href: "/vision",
          title: k.title,
          detail: k.body.slice(0, 110) + (k.body.length > 110 ? "…" : ""),
        })),
      },
    );
  }
  const found = groups.filter((g) => g.hits.length);

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
      <h1 className="text-3xl font-black tracking-tight text-petrol">{t("title")}</h1>
      <div className="mt-4">
        <SearchBox initial={raw} />
      </div>
      {q.length >= 2 ? (
        found.length ? (
          <div className="mt-6 space-y-6" data-testid="search-results">
            {found.map((g) => (
              <section key={g.key}>
                <h2 className="text-sm font-bold uppercase tracking-wider text-muted">{t(`groups.${g.key}`)}</h2>
                <ul className="mt-2 divide-y divide-ink/10 overflow-hidden rounded-2xl border border-brand/20 bg-surface/90">
                  {g.hits.map((h) => (
                    <li key={`${g.key}-${h.href}-${h.title}`}>
                      <Link href={h.href} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-mist">
                        <span className="min-w-0">
                          <span className="block font-semibold">{h.title}</span>
                          {h.detail ? <span className="block truncate text-xs text-muted">{h.detail}</span> : null}
                        </span>
                        <span className="text-petrol" aria-hidden="true">→</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        ) : (
          <p className="mt-6 text-muted">{t("none", { q })}</p>
        )
      ) : (
        <p className="mt-6 text-sm text-muted">{t("hint")}</p>
      )}
    </main>
  );
}
