import { evaluatedIndicatorsByArea, globalEvaluation, STROKE_CATEGORIES, STROKES_BY_CATEGORY, strokeCategory, type GlobalInput } from "@playnex/core";
import { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui";
import { GlobalToggle } from "@/components/vision/global-toggle";
import { Link } from "@/i18n/navigation";
import type { createClient } from "@/lib/supabase/server";

type DB = Awaited<ReturnType<typeof createClient>>;
type Row = {
  id: string;
  stroke: string | null;
  title: string | null;
  in_global: boolean;
  created_at: string;
  vision_analyses: { id: string; vision_evaluations: Ev | Ev[] | null }[];
};
type Ev = { overall: number | null; confidence: number; areas: GlobalInput["areas"]; indicators?: { code: string; name: string; area: string; score: number | null }[] };

/**
 * Evaluación del jugador: todos sus análisis por familia (ataque, defensa, transición) y la
 * evaluación global calculada SOLO con los que el jugador ha marcado.
 */
export async function PlayerEvaluation({ supabase, userId, locale }: { supabase: DB; userId: string; locale: string }) {
  const t = await getTranslations("Vision.global");
  const tc = await getTranslations("Vision.categories");
  const ts = await getTranslations("Vision.admin.strokes");
  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const df = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });

  const { data } = await supabase
    .from("vision_videos")
    .select("id, stroke, title, in_global, created_at, vision_analyses(id, vision_evaluations(overall, confidence, areas, indicators))")
    .eq("user_id", userId)
    .eq("take_primary", true)
    .order("created_at", { ascending: false });
  const rows = ((data ?? []) as unknown as Row[]).map((r) => {
    const a = r.vision_analyses[0];
    const e = a ? (Array.isArray(a.vision_evaluations) ? a.vision_evaluations[0] : a.vision_evaluations) : null;
    return { ...r, analysisId: a?.id ?? null, ev: e ?? null };
  });
  const selected = rows.filter((r) => r.in_global && r.ev);
  const g = globalEvaluation(selected.map((r) => ({ stroke: r.stroke, overall: r.ev!.overall, confidence: Number(r.ev!.confidence), areas: r.ev!.areas ?? [] })));
  const byArea = evaluatedIndicatorsByArea(
    selected.filter((r) => r.analysisId).map((r) => ({ analysisId: r.analysisId!, stroke: r.stroke, indicators: r.ev!.indicators ?? [] })),
  );
  const score = (n: number | null) => (n === null ? "—" : nf.format(n));
  const others = rows.filter((r) => !r.stroke || !strokeCategory(r.stroke));

  const item = (r: (typeof rows)[number]) => (
    <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
      <span className="min-w-0">
        {r.analysisId ? (
          <Link href={`/vision/analysis/${r.analysisId}`} className="font-semibold hover:underline">
            {r.title || df.format(new Date(r.created_at))}
          </Link>
        ) : (
          <span className="font-semibold">{r.title || df.format(new Date(r.created_at))}</span>
        )}
        <span className="block text-xs text-muted">
          {df.format(new Date(r.created_at))} · {r.ev?.overall !== null && r.ev?.overall !== undefined ? `${nf.format(Number(r.ev.overall))} /10` : t("noScore")}
        </span>
      </span>
      <GlobalToggle videoId={r.id} inGlobal={r.in_global} compact />
    </li>
  );

  return (
    <div className="space-y-4" data-testid="player-evaluation">
      <Card>
        <h2 className="text-lg font-bold">{t("title")}</h2>
        <p className="mt-1 text-xs text-muted">{t("help")}</p>
        <p className="mt-3 text-5xl font-black text-petrol">
          {score(g.overall)}
          <span className="text-lg text-muted"> /10</span>
        </p>
        <p className="text-xs text-muted">{t("count", { n: selected.length, total: rows.length })}</p>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          {STROKE_CATEGORIES.map((c) => (
            <div key={c} className="rounded-xl bg-mist p-2">
              <p className="text-xs font-semibold">{tc(c)}</p>
              <p className="text-xl font-black">{score(g.byCategory[c].overall)}</p>
              <p className="text-[10px] text-muted">{t("analyses", { n: g.byCategory[c].count })}</p>
            </div>
          ))}
        </div>
        {g.areas.length ? (
          <ul className="mt-3 space-y-1 text-sm">
            {g.areas.map((a) => {
              const inds = byArea[a.code] ?? [];
              return (
                <li key={a.code}>
                  <details data-testid={`area-${a.code}`}>
                    <summary className="flex cursor-pointer justify-between gap-2">
                      <span>
                        {a.name} <span className="text-xs text-brand-dark underline">{t("indicatorsLink", { n: inds.length })}</span>
                      </span>
                      <span className="font-bold">{score(a.score)}</span>
                    </summary>
                    {inds.length ? (
                      <ul className="mt-2 space-y-2 rounded-xl bg-mist p-3 text-xs">
                        {inds.map((i) => (
                          <li key={i.code}>
                            <p className="font-semibold">
                              {i.name} · {score(i.score)}
                            </p>
                            <p className="flex flex-wrap gap-x-3">
                              {i.analyses.map((x) => (
                                <Link key={x.analysisId} href={`/vision/analysis/${x.analysisId}#ind-${i.code}`} className="text-brand-dark underline">
                                  {x.stroke ? ts(x.stroke as "derecha") : t("analysis")} ({score(x.score)})
                                </Link>
                              ))}
                            </p>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-1 text-xs text-muted">{t("noIndicators")}</p>
                    )}
                  </details>
                </li>
              );
            })}
          </ul>
        ) : null}
      </Card>

      {STROKE_CATEGORIES.map((c) => {
        const mine = rows.filter((r) => r.stroke && strokeCategory(r.stroke) === c);
        const strokes = STROKES_BY_CATEGORY[c];
        const missing = strokes.filter((s) => !mine.some((r) => r.stroke === s));
        return (
          <details key={c} className="rounded-2xl bg-surface p-5 shadow-sm" data-testid={`evaluation-${c}`}>
            <summary className="flex cursor-pointer items-center justify-between gap-2">
              <span className="text-lg font-bold text-petrol">{tc(c)}</span>
              <span className="text-xs text-muted">{t("analyses", { n: mine.length })}</span>
            </summary>
            {strokes
              .filter((s) => mine.some((r) => r.stroke === s))
              .map((s) => (
                <div key={s} className="mt-3">
                  <p className="text-sm font-bold">{ts(s as "derecha")}</p>
                  <ul className="divide-y divide-ink/10 text-sm">{mine.filter((r) => r.stroke === s).map(item)}</ul>
                </div>
              ))}
            {missing.length ? (
              <p className="mt-3 text-xs text-muted">
                {t("notAnalyzed")} {missing.map((s) => ts(s as "derecha")).join(", ")}
              </p>
            ) : null}
          </details>
        );
      })}

      {others.length ? (
        <details className="rounded-2xl bg-surface p-5 shadow-sm">
          <summary className="cursor-pointer text-lg font-bold text-petrol">{tc("other")}</summary>
          <ul className="mt-2 divide-y divide-ink/10 text-sm">{others.map(item)}</ul>
        </details>
      ) : null}
    </div>
  );
}
