import { getLocale, getTranslations } from "next-intl/server";
import { activateMethodology, toggleExercise } from "@/app/actions/vision";
import { Badge, buttonClass, Card } from "@/components/ui";
import { deleteKnowledge } from "@/app/actions/vision";
import { ExerciseForm, KnowledgeForm, MethodologyForm, StrokeGuideForm, VisionPlanForm } from "@/components/vision/forms";
import { knowledgeArticles, strokeGuides } from "@/lib/vision";
import { STROKE_CODES } from "@playnex/core";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/lib/admin";

type M = { id: string; version: number; name: string; status: string; config: unknown; notes: string | null; created_at: string };
type E = { id: string; code: string; name: string; targets: string[]; level_min: number; level_max: number; min_age: number; minutes: number; difficulty: number; status: string };
type V = { id: string; title: string | null; created_at: string; consent_training: boolean; storage_path: string | null };

export default async function AdminVisionPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const { supabase } = await requireAdmin(locale, "/admin/vision");
  const t = await getTranslations("Vision.admin");
  const tref = await getTranslations("Vision.references");
  const loc = await getLocale();
  const df = new Intl.DateTimeFormat(loc, { dateStyle: "medium" });

  const [{ data: ms }, { data: es }, { data: vs }, { data: labels }] = await Promise.all([
    supabase.from("vision_methodologies").select("id, version, name, status, config, notes, created_at").order("version", { ascending: false }),
    supabase.from("vision_exercises").select("id, code, name, targets, level_min, level_max, min_age, minutes, difficulty, status").order("code"),
    supabase.from("vision_videos").select("id, title, created_at, consent_training, storage_path").eq("consent_training", true).not("storage_path", "is", null).order("created_at", { ascending: false }).limit(50),
    supabase.from("vision_labels").select("video_id"),
  ]);
  // Activos primero (en el orden de la metodología); los antiguos, al final
  const guides = (await strokeGuides(supabase)).sort((a, b) => Number(!a.active) - Number(!b.active) || STROKE_CODES.indexOf(a.stroke) - STROKE_CODES.indexOf(b.stroke));
  const tv = await getTranslations("Vision.analyzer.views");
  const tk = await getTranslations("Vision.memory");
  const tpl = await getTranslations("Vision.plans");
  const tcat = await getTranslations("Vision.categories");
  const articles = await knowledgeArticles(supabase);
  const { data: qs } = await supabase.from("vision_questions").select("question, answered, created_at").order("created_at", { ascending: false }).limit(200);
  const questions = (qs ?? []) as { question: string; answered: boolean; created_at: string }[];
  const unanswered = [...new Map(questions.filter((q) => !q.answered).map((q) => [q.question.toLowerCase(), q])).values()].slice(0, 40);
  const methodologies = (ms ?? []) as M[];
  const exercises = (es ?? []) as E[];
  const videos = (vs ?? []) as V[];
  const active = methodologies.find((m) => m.status === "active");
  const count = new Map<string, number>();
  for (const l of (labels ?? []) as { video_id: string }[]) count.set(l.video_id, (count.get(l.video_id) ?? 0) + 1);

  return (
    <div className="space-y-6">
      <Card data-testid="vision-references-link">
        <h2 className="text-lg font-bold">{tref("title")}</h2>
        <p className="mt-1 text-sm text-muted">{tref("intro")}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href="/admin/vision/references" className={buttonClass.secondary}>
            {tref("open")}
          </Link>
          <Link href="/admin/vision/validate" className={buttonClass.secondary}>
            {tref("openValidate")}
          </Link>
          <Link href="/admin/vision/lab" className={buttonClass.primary} data-testid="open-lab-admin">
            {tref("openLab")}
          </Link>
          <Link href="/admin/vision/v3" className={buttonClass.secondary} data-testid="open-v3-admin">
            {tref("openV3")}
          </Link>
        </div>
      </Card>
      <Card data-testid="vision-methodologies">
        <h2 className="text-lg font-bold">{t("methodologyTitle")}</h2>
        <p className="mt-1 text-sm text-muted">{t("methodologyHelp")}</p>
        <ul className="mt-3 divide-y divide-ink/10 text-sm">
          {methodologies.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                <span className="font-semibold">v{m.version} · {m.name}</span>
                <span className="block text-xs text-muted">{df.format(new Date(m.created_at))}{m.notes ? ` · ${m.notes}` : ""}</span>
              </span>
              <span className="flex items-center gap-2">
                <Badge tone={m.status === "active" ? "success" : "neutral"}>{t(`status.${m.status}` as "status.active")}</Badge>
                {m.status !== "active" ? (
                  <form action={activateMethodology}>
                    <input type="hidden" name="id" value={m.id} />
                    <button type="submit" className="font-semibold text-petrol hover:underline">
                      {t("activate")}
                    </button>
                  </form>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-semibold text-petrol">{t("newVersion")}</summary>
          <div className="mt-3">
            <MethodologyForm initialJson={JSON.stringify(active?.config ?? {}, null, 2)} />
          </div>
        </details>
      </Card>

      <Card data-testid="vision-plans">
        <h2 className="text-lg font-bold">{tpl("title")}</h2>
        <p className="mt-1 text-sm text-muted">{tpl("help")}</p>
        <div className="mt-3">
          <VisionPlanForm />
        </div>
      </Card>

      <Card data-testid="vision-memory">
        <h2 className="text-lg font-bold">{tk("title")}</h2>
        <p className="mt-1 text-sm text-muted">{tk("help")}</p>
        <ul className="mt-3 divide-y divide-ink/10 text-sm">
          {articles.map((a) => (
            <li key={a.id} className="py-2">
              <details>
                <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2">
                  <span>
                    <span className="font-semibold">{a.title}</span>
                    <span className="block text-xs text-muted">
                      {tk(`categories.${a.category}` as "categories.general")}
                      {a.stroke_category ? ` · ${tcat(a.stroke_category)}` : ""}
                    </span>
                  </span>
                  <Badge tone={a.status === "validated" ? "success" : "warning"}>{a.status === "validated" ? tk("validated") : tk("draft")}</Badge>
                </summary>
                <div className="mt-3 space-y-2">
                  <KnowledgeForm article={a} />
                  <form action={deleteKnowledge}>
                    <input type="hidden" name="id" value={a.id} />
                    <button type="submit" className="text-xs font-semibold text-red-700 hover:underline">
                      {tk("delete")}
                    </button>
                  </form>
                </div>
              </details>
            </li>
          ))}
        </ul>
        <details className="mt-4 rounded-xl bg-mist p-3">
          <summary className="cursor-pointer font-semibold">{tk("new")}</summary>
          <div className="mt-3">
            <KnowledgeForm />
          </div>
        </details>
        <div className="mt-6" data-testid="vision-unanswered">
          <h3 className="font-bold">{tk("unanswered")}</h3>
          <p className="text-xs text-muted">{tk("unansweredHelp", { n: questions.length, a: questions.filter((q) => q.answered).length })}</p>
          {unanswered.length ? (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
              {unanswered.map((q) => (
                <li key={q.created_at + q.question}>{q.question}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-muted">{tk("noUnanswered")}</p>
          )}
        </div>
      </Card>

      <Card data-testid="vision-guides">
        <h2 className="text-lg font-bold">{t("guidesTitle")}</h2>
        <p className="mt-1 text-sm text-muted">{t("guidesHelp")}</p>
        <ul className="mt-3 divide-y divide-ink/10 text-sm">
          {guides.map((g) => (
            <li key={g.stroke} className="py-2">
              <details>
                <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2">
                  <span>
                    <span className="font-semibold">{g.name}</span>
                    <span className="block text-xs text-muted">
                      {tcat(g.category)}
                      {g.active ? "" : ` · ${t("guideInactive")}`} · {t("guideLine", { view: tv(g.required_view), steps: g.steps.length, positions: g.positions.length })}
                    </span>
                  </span>
                  <Badge tone={g.status === "validated" ? "success" : "warning"}>{g.status === "validated" ? t("guideValidated") : t("guideDraft")}</Badge>
                </summary>
                <div className="mt-3">
                  <StrokeGuideForm guide={g} />
                </div>
              </details>
            </li>
          ))}
        </ul>
      </Card>

      <Card data-testid="vision-exercises">
        <h2 className="text-lg font-bold">{t("exercisesTitle", { n: exercises.length })}</h2>
        <ul className="mt-3 divide-y divide-ink/10 text-sm">
          {exercises.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                <span className="font-semibold">{e.name}</span>
                <span className="block text-xs text-muted">
                  {e.code} · {e.targets.join(", ")} · {t("exLine", { min: Number(e.level_min), max: Number(e.level_max), age: e.min_age, minutes: e.minutes, d: e.difficulty })}
                </span>
              </span>
              <form action={toggleExercise}>
                <input type="hidden" name="id" value={e.id} />
                <input type="hidden" name="status" value={e.status} />
                <button type="submit" className="font-semibold text-petrol hover:underline">
                  {e.status === "active" ? t("archive") : t("activate")}
                </button>
              </form>
            </li>
          ))}
        </ul>
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-semibold text-petrol">{t("addExercise")}</summary>
          <div className="mt-3">
            <ExerciseForm />
          </div>
        </details>
      </Card>

      <Card>
        <h2 className="text-lg font-bold">{t("labelingTitle")}</h2>
        <p className="mt-1 text-sm text-muted">{t("labelingHelp")}</p>
        {videos.length === 0 ? (
          <p className="mt-3 text-sm text-muted">{t("noVideos")}</p>
        ) : (
          <ul className="mt-3 divide-y divide-ink/10 text-sm">
            {videos.map((v) => (
              <li key={v.id} className="flex items-center justify-between py-2">
                <span>
                  {v.title || df.format(new Date(v.created_at))} <span className="text-muted">· {t("labels", { n: count.get(v.id) ?? 0 })}</span>
                </span>
                <Link href={`/admin/vision/label/${v.id}`} className={buttonClass.secondary}>
                  {t("label")}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
