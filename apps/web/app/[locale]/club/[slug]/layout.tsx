import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { Badge, buttonClass } from "@/components/ui";
import { ClubNav } from "@/components/club-nav";
import { Link } from "@/i18n/navigation";
import { getClubContext } from "@/lib/club";

const statusTone = { pending: "warning", active: "success", suspended: "danger" } as const;

export default async function ClubLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const { org, role } = await getClubContext(locale, slug);
  const t = await getTranslations("ClubPanel");
  const tStatus = await getTranslations("Status");
  const tRole = await getTranslations("Roles");

  return (
    <div className="mx-auto w-full max-w-5xl px-6 py-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wider text-muted">{t("eyebrow")}</p>
          <h1 className="mt-1 text-3xl font-black tracking-tight">{org.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">
            <Badge tone={statusTone[org.status]}>{tStatus(org.status)}</Badge>
            {role ? <span>{tRole(role)}</span> : <span>{t("platformAccess")}</span>}
          </div>
        </div>
        {org.status === "active" ? (
          <Link href={`/clubs/${org.slug}`} className={buttonClass.secondary}>
            {t("publicPage")}
          </Link>
        ) : null}
      </div>
      <ClubNav slug={org.slug} />
      <div className="mt-8">{children}</div>
    </div>
  );
}
