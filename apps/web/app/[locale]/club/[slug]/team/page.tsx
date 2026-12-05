import type { MemberRole } from "@playnex/core";
import { getTranslations } from "next-intl/server";
import { removeMember } from "@/app/actions/club";
import { InviteMemberForm } from "@/components/club-forms";
import { Alert, Card } from "@/components/ui";
import { getClubContext } from "@/lib/club";

type Member = { user_id: string; role: MemberRole; display_name: string; email: string | null };

export default async function TeamPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  const { supabase, user, org, isOwner } = await getClubContext(locale, slug, "/team");
  const t = await getTranslations("ClubPanel.team");
  const tRole = await getTranslations("Roles");

  const { data } = await supabase.rpc("list_organization_members", { p_organization_id: org.id });
  const members = (data ?? []) as Member[];

  return (
    <div className="space-y-6">
      <Card>
        <h2 className="text-lg font-bold">{t("title", { count: members.length })}</h2>
        <ul className="mt-4 divide-y divide-ink/10">
          {members.map((m) => (
            <li key={m.user_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <p className="font-semibold">
                  {m.display_name}
                  {m.user_id === user.id ? <span className="text-muted"> ({t("you")})</span> : null}
                </p>
                <p className="text-sm text-muted">
                  {tRole(m.role)}
                  {m.email ? ` · ${m.email}` : ""}
                </p>
              </div>
              {isOwner && m.user_id !== user.id ? (
                <form action={removeMember}>
                  <input type="hidden" name="organizationId" value={org.id} />
                  <input type="hidden" name="userId" value={m.user_id} />
                  <button type="submit" className="text-sm font-semibold text-red-700 hover:underline">
                    {t("remove")}
                  </button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      </Card>

      {isOwner ? (
        <Card>
          <h2 className="text-lg font-bold">{t("addTitle")}</h2>
          <p className="mt-1 text-sm text-muted">{t("addHelp")}</p>
          <div className="mt-4">
            <InviteMemberForm organizationId={org.id} />
          </div>
          <dl className="mt-6 grid gap-3 text-sm sm:grid-cols-2">
            {(["owner", "manager", "staff", "coach", "referee"] as const).map((r) => (
              <div key={r}>
                <dt className="font-semibold">{tRole(r)}</dt>
                <dd className="text-muted">{t(`roles.${r}`)}</dd>
              </div>
            ))}
          </dl>
        </Card>
      ) : (
        <Alert>{t("onlyOwner")}</Alert>
      )}
    </div>
  );
}
