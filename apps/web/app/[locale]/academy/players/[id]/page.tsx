import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { AiPlayerProposal, PlayerNotesForm } from "@/components/academy/forms";
import { Card, PageShell } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { claudeConfig } from "@/lib/ai-claude";
import { requireUser } from "@/lib/auth";

type EvalRow = { analysis_id: string; created_at: string; stroke: string | null; overall: number | null; strengths: { label: string }[]; issues: { label: string }[] };

/**
 * Ficha del jugador para su academia: las evaluaciones que él ha incluido en su evaluación general,
 * su evolución desde que usa PuntoLab, las observaciones del entrenador y la propuesta de la IA.
 */
export default async function AcademyPlayerPage({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ a?: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const { a } = await searchParams;
  const { supabase } = await requireUser(locale, "/academy");
  const uuid = /^[0-9a-f-]{36}$/i;
  if (!a || !uuid.test(a) || !uuid.test(id)) notFound();
  const t = await getTranslations("Academy");
  const ts = await getTranslations("Vision.admin.strokes");

  const { data: roster } = await supabase.rpc("academy_roster", { p_academy: a });
  const player = ((roster ?? []) as { user_id: string; role: string; status: string; name: string; level: number | null }[]).find(
    (r) => r.user_id === id && r.role === "player" && r.status === "active",
  );
  if (!player) notFound();

  const [{ data: evData }, { data: notes }] = await Promise.all([
    supabase.rpc("academy_player_evaluations", { p_academy: a, p_player: id }),
    supabase.from("academy_player_notes").select("notes, ai_proposal, ai_at").eq("academy_id", a).eq("player_id", id).maybeSingle(),
  ]);
  const evals = ((evData ?? []) as EvalRow[]).filter((e) => e.overall !== null);
  const df = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  const strokeName = (s: string | null) => (s ? ts(s as "derecha") : "—");

  // Evolución: nota media de cada golpe (primera vs última) y la línea de todas las notas
  const byStroke = new Map<string, EvalRow[]>();
  for (const e of evals) {
    const k = e.stroke ?? "—";
    byStroke.set(k, [...(byStroke.get(k) ?? []), e]);
  }
  const first = evals[0];
  const last = evals.at(-1);
  const avg = (xs: EvalRow[]) => xs.reduce((s, e) => s + Number(e.overall), 0) / xs.length;
  const W = 600;
  const H = 160;
  const pts = evals.map((e, i) => ({
    x: evals.length > 1 ? 20 + (i / (evals.length - 1)) * (W - 40) : W / 2,
    y: H - 15 - (Number(e.overall) / 10) * (H - 30),
  }));

  return (
    <PageShell title={player.name} subtitle={player.level !== null ? `${t("level")} ${Number(player.level).toFixed(2)}` : undefined} wide>
      <div className="space-y-6">
        <Link href={{ pathname: "/academy", query: { a } }} className="text-sm font-semibold text-petrol hover:underline">
          ← {t("backToAcademy")}
        </Link>

        <Card data-testid="player-evolution">
          <h2 className="text-lg font-bold">{t("evolution")}</h2>
          {evals.length ? (
            <>
              <p className="mt-1 text-sm text-muted">
                {t("evolutionSummary", {
                  n: evals.length,
                  since: df.format(new Date(first!.created_at)),
                  first: nf.format(Number(first!.overall)),
                  last: nf.format(Number(last!.overall)),
                })}
              </p>
              <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 h-40 w-full" role="img" aria-label={t("evolution")}>
                {[0, 5, 10].map((v) => (
                  <g key={v}>
                    <line x1={20} x2={W - 20} y1={H - 15 - (v / 10) * (H - 30)} y2={H - 15 - (v / 10) * (H - 30)} stroke="currentColor" strokeOpacity={0.12} />
                    <text x={2} y={H - 11 - (v / 10) * (H - 30)} fontSize={10} fill="currentColor" opacity={0.5}>
                      {v}
                    </text>
                  </g>
                ))}
                {pts.length > 1 ? <polyline points={pts.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke="var(--color-brand)" strokeWidth={2.5} /> : null}
                {pts.map((p, i) => (
                  <circle key={i} cx={p.x} cy={p.y} r={4} fill="var(--color-brand)">
                    <title>{`${strokeName(evals[i]!.stroke)} · ${nf.format(Number(evals[i]!.overall))} · ${df.format(new Date(evals[i]!.created_at))}`}</title>
                  </circle>
                ))}
              </svg>
              <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {[...byStroke.entries()].map(([stroke, xs]) => {
                  const d = Number(xs.at(-1)!.overall) - Number(xs[0]!.overall);
                  return (
                    <div key={stroke} className="rounded-xl bg-mist p-3 text-sm">
                      <p className="font-semibold">{strokeName(stroke === "—" ? null : stroke)}</p>
                      <p>
                        {t("strokeAvg", { avg: nf.format(avg(xs)), n: xs.length })}
                        {xs.length > 1 ? (
                          <span className={`ml-2 font-bold ${d >= 0 ? "text-petrol" : "text-red-600"}`}>
                            {d >= 0 ? "▲" : "▼"} {nf.format(Math.abs(d))}
                          </span>
                        ) : null}
                      </p>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <p className="mt-1 text-sm text-muted">{t("noEvaluations")}</p>
          )}
        </Card>

        <Card data-testid="player-evaluations">
          <h2 className="text-lg font-bold">{t("evaluationsTitle")}</h2>
          <p className="mt-1 text-xs text-muted">{t("evaluationsHelp")}</p>
          {evals.length ? (
            <ul className="mt-3 divide-y divide-ink/10 text-sm">
              {[...evals].reverse().map((e) => (
                <li key={e.analysis_id} className="py-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-semibold">{strokeName(e.stroke)}</span>
                    <span>
                      <b className="text-petrol">{nf.format(Number(e.overall))}</b>/10 · <span className="text-muted">{df.format(new Date(e.created_at))}</span>
                    </span>
                  </div>
                  {e.issues.length ? <p className="text-xs text-muted">{t("toImprove")}: {e.issues.slice(0, 3).map((x) => x.label).join("; ")}</p> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-muted">{t("noEvaluations")}</p>
          )}
        </Card>

        <Card>
          <h2 className="text-lg font-bold">{t("notesTitle")}</h2>
          <div className="mt-3">
            <PlayerNotesForm academyId={a} playerId={id} initial={(notes?.notes as string | undefined) ?? ""} />
          </div>
        </Card>

        <Card>
          <h2 className="text-lg font-bold">{t("aiTitle")}</h2>
          <div className="mt-3">
            {claudeConfig() ? (
              <AiPlayerProposal
                academyId={a}
                playerId={id}
                initial={(notes?.ai_proposal as string | null | undefined) ?? null}
                initialAt={(notes?.ai_at as string | null | undefined) ?? null}
              />
            ) : (
              <p className="text-sm text-muted">{t("aiOff")}</p>
            )}
          </div>
        </Card>
      </div>
    </PageShell>
  );
}
