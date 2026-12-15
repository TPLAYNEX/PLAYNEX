import { groupByPhase, trainingMinutes, type TrainingExercise } from "@playnex/core";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { deleteTraining, removeMember, respondAcademy } from "@/app/actions/academy";
import { CreateAcademyForm, InviteMemberForm } from "@/components/academy/forms";
import { Alert, Badge, buttonClass, Card, PageShell } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/auth";

type Membership = { academy_id: string; role: "owner" | "coach" | "player"; status: "pending" | "active"; academies: { name: string } | null };
type RosterRow = { user_id: string; role: "owner" | "coach" | "player"; status: "pending" | "active"; name: string; email: string; level: number | null };
type Training = { id: string; academy_id: string; title: string; notes: string | null; exercises: TrainingExercise[]; created_at: string; updated_at: string };

/**
 * Mi academia:
 *  - Invitaciones pendientes (aceptar o rechazar).
 *  - Mis entrenamientos: los que me ha enviado mi academia.
 *  - Para el equipo técnico (propietario y entrenadores): miembros, entrenamientos y «Mis jugadores».
 */
export default async function AcademyPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ a?: string; saved?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const { supabase, user } = await requireUser(locale, "/academy");
  const t = await getTranslations("Academy");
  const df = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  const nf = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const { data: mine } = await supabase.from("academy_members").select("academy_id, role, status, academies(name)").eq("user_id", user.id);
  const memberships = (mine ?? []) as unknown as Membership[];
  const pending = memberships.filter((m) => m.status === "pending");
  const staffOf = memberships.filter((m) => m.status === "active" && m.role !== "player");
  const current = staffOf.find((m) => m.academy_id === sp.a) ?? staffOf[0] ?? null;

  // Entrenamientos que me han enviado
  const { data: assigned } = await supabase
    .from("academy_training_assignments")
    .select("assigned_at, academy_trainings(id, academy_id, title, notes, exercises, created_at, updated_at)")
    .eq("user_id", user.id)
    .order("assigned_at", { ascending: false })
    .limit(30);
  const received = ((assigned ?? []) as unknown as { assigned_at: string; academy_trainings: Training | null }[]).filter((x) => x.academy_trainings);

  // Equipo técnico: miembros, entrenamientos y jugadores
  let roster: RosterRow[] = [];
  let trainings: Training[] = [];
  let evalCount = new Map<string, number>();
  if (current) {
    const [{ data: r }, { data: tr }] = await Promise.all([
      supabase.rpc("academy_roster", { p_academy: current.academy_id }),
      supabase.from("academy_trainings").select("id, academy_id, title, notes, exercises, created_at, updated_at").eq("academy_id", current.academy_id).order("updated_at", { ascending: false }),
    ]);
    roster = (r ?? []) as RosterRow[];
    trainings = (tr ?? []) as Training[];
    const players = roster.filter((m) => m.role === "player" && m.status === "active");
    const counts = await Promise.all(
      players.map(async (p) => {
        const { data } = await supabase.rpc("academy_player_evaluations", { p_academy: current.academy_id, p_player: p.user_id });
        return [p.user_id, (data ?? []).length] as const;
      }),
    );
    evalCount = new Map(counts);
  }
  const isOwner = current?.role === "owner";
  const players = roster.filter((m) => m.role === "player");
  const staff = roster.filter((m) => m.role !== "player");

  const tp = await getTranslations("Academy.phases");
  const tk = await getTranslations("Academy.kinds");
  const trainingView = (tr: Training) => {
    const mins = trainingMinutes(tr.exercises);
    return (
      <div className="mt-3 space-y-3 text-sm">
        {tr.notes ? <p className="whitespace-pre-line text-muted">{tr.notes}</p> : null}
        {groupByPhase(tr.exercises).map((g) => (
          <div key={g.phase}>
            <p className="font-bold text-petrol">
              {tp(g.phase)} · {t("minutes", { n: mins.byPhase[g.phase] })}
            </p>
            <ul className="mt-1 space-y-1">
              {g.exercises.map((e, i) => (
                <li key={i} className="rounded-xl bg-mist p-2">
                  <span className="mr-2 inline-block rounded-full bg-paper px-2 py-0.5 text-xs font-semibold">{tk(e.kind)}</span>
                  <span className="mr-2 text-xs text-muted">{t("minutes", { n: e.minutes })}</span>
                  <span className="whitespace-pre-line">{e.text}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    );
  };

  return (
    <PageShell title={t("title")} subtitle={t("subtitle")} wide>
      <div className="space-y-6">
        {sp.saved ? <Alert tone="success">{t("trainingSaved")}</Alert> : null}

        {pending.length ? (
          <Card data-testid="academy-invitations">
            <h2 className="text-lg font-bold">{t("invitationsTitle")}</h2>
            <ul className="mt-3 space-y-2">
              {pending.map((m) => (
                <li key={m.academy_id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-mist p-3">
                  <span>
                    {t("invitedAs", { academy: m.academies?.name ?? "", role: t(`roles.${m.role}`) })}
                    <span className="block text-xs text-muted">{t("invitedNote")}</span>
                  </span>
                  <span className="flex gap-2">
                    <form action={respondAcademy}>
                      <input type="hidden" name="academyId" value={m.academy_id} />
                      <input type="hidden" name="accept" value="1" />
                      <SubmitButton>{t("accept")}</SubmitButton>
                    </form>
                    <form action={respondAcademy}>
                      <input type="hidden" name="academyId" value={m.academy_id} />
                      <input type="hidden" name="accept" value="0" />
                      <SubmitButton variant="secondary">{t("decline")}</SubmitButton>
                    </form>
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}

        {received.length ? (
          <section className="space-y-3" data-testid="academy-received">
            <h2 className="text-xl font-black text-petrol">{t("myTrainings")}</h2>
            {received.map(({ assigned_at, academy_trainings: tr }) => (
              <Card key={tr!.id}>
                <details>
                  <summary className="cursor-pointer">
                    <span className="font-bold">{tr!.title}</span>{" "}
                    <span className="text-sm text-muted">
                      · {t("minutes", { n: trainingMinutes(tr!.exercises).total })} · {df.format(new Date(assigned_at))}
                    </span>
                  </summary>
                  {trainingView(tr!)}
                </details>
              </Card>
            ))}
          </section>
        ) : null}

        {staffOf.length > 1 ? (
          <nav className="flex flex-wrap gap-2" aria-label={t("chooseAcademy")}>
            {staffOf.map((m) => (
              <Link
                key={m.academy_id}
                href={{ pathname: "/academy", query: { a: m.academy_id } }}
                className={`rounded-full px-4 py-2 text-sm font-bold ${m.academy_id === current?.academy_id ? "bg-petrol text-brand-ink" : "bg-surface hover:bg-mist"}`}
              >
                {m.academies?.name}
              </Link>
            ))}
          </nav>
        ) : null}

        {current ? (
          <>
            <h2 className="text-2xl font-black tracking-tight">{current.academies?.name}</h2>

            {/* Mis jugadores */}
            <section className="space-y-3" data-testid="academy-players">
              <h3 className="text-xl font-black text-petrol">{t("myPlayers")}</h3>
              <p className="text-sm text-muted">{t("myPlayersHelp")}</p>
              {players.length ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {players.map((p) => (
                    <Card key={p.user_id} className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-bold">{p.name}</p>
                        <p className="text-xs text-muted">
                          {p.level !== null ? `${t("level")} ${nf.format(Number(p.level))} · ` : ""}
                          {p.status === "pending" ? t("pendingShort") : t("evaluations", { n: evalCount.get(p.user_id) ?? 0 })}
                        </p>
                      </div>
                      {p.status === "active" ? (
                        <Link href={{ pathname: `/academy/players/${p.user_id}`, query: { a: current.academy_id } }} className={buttonClass.secondary}>
                          {t("viewPlayer")}
                        </Link>
                      ) : (
                        <Badge tone="warning">{t("pending")}</Badge>
                      )}
                    </Card>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted">{t("noPlayers")}</p>
              )}
            </section>

            {/* Entrenamientos */}
            <section className="space-y-3" data-testid="academy-trainings">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-xl font-black text-petrol">{t("trainings")}</h3>
                <Link href={{ pathname: "/academy/trainings/new", query: { a: current.academy_id } }} className={buttonClass.primary} data-testid="academy-new-training">
                  {t("newTraining")}
                </Link>
              </div>
              {trainings.length ? (
                trainings.map((tr) => (
                  <Card key={tr.id}>
                    <details>
                      <summary className="cursor-pointer">
                        <span className="font-bold">{tr.title}</span>{" "}
                        <span className="text-sm text-muted">
                          · {t("minutes", { n: trainingMinutes(tr.exercises).total })} · {df.format(new Date(tr.updated_at))}
                        </span>
                      </summary>
                      {trainingView(tr)}
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Link href={{ pathname: `/academy/trainings/${tr.id}`, query: { a: current.academy_id } }} className={buttonClass.secondary}>
                          {t("editTraining")}
                        </Link>
                        <form action={deleteTraining}>
                          <input type="hidden" name="id" value={tr.id} />
                          <SubmitButton variant="secondary">{t("deleteTraining")}</SubmitButton>
                        </form>
                      </div>
                    </details>
                  </Card>
                ))
              ) : (
                <p className="text-sm text-muted">{t("noTrainings")}</p>
              )}
            </section>

            {/* Miembros */}
            <section className="space-y-3" data-testid="academy-members">
              <h3 className="text-xl font-black text-petrol">{t("members")}</h3>
              <Card>
                <InviteMemberForm academyId={current.academy_id} canInviteCoach={isOwner} />
              </Card>
              <Card>
                <ul className="divide-y divide-ink/10 text-sm">
                  {[...staff, ...players].map((m) => (
                    <li key={m.user_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span className="min-w-0">
                        <span className="font-semibold">{m.name}</span> <span className="text-muted">· {m.email}</span>
                      </span>
                      <span className="flex items-center gap-2">
                        <Badge tone={m.role === "player" ? "neutral" : "success"}>{t(`roles.${m.role}`)}</Badge>
                        {m.status === "pending" ? <Badge tone="warning">{t("pending")}</Badge> : null}
                        {m.role !== "owner" && (isOwner || m.role === "player") ? (
                          <form action={removeMember}>
                            <input type="hidden" name="academyId" value={current.academy_id} />
                            <input type="hidden" name="userId" value={m.user_id} />
                            <button type="submit" className="text-xs font-semibold text-red-600 hover:underline">
                              {t("remove")}
                            </button>
                          </form>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            </section>
          </>
        ) : (
          <Card data-testid="academy-create">
            <h2 className="text-lg font-bold">{t("createTitle")}</h2>
            <p className="mt-1 text-sm text-muted">{t("createHelp")}</p>
            <div className="mt-3">
              <CreateAcademyForm />
            </div>
          </Card>
        )}
      </div>
    </PageShell>
  );
}
