import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { AdminNav } from "@/components/admin-nav";
import { requireAdmin } from "@/lib/admin";

export default async function AdminLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { role } = await requireAdmin(locale);
  const t = await getTranslations("Admin");
  const tRole = await getTranslations("PlatformRoles");
  return (
    <div className="mx-auto w-full max-w-6xl px-6 py-8">
      <p className="text-sm font-semibold uppercase tracking-wider text-muted">{tRole(role)}</p>
      <h1 className="mt-1 text-3xl font-black tracking-tight text-petrol">{t("title")}</h1>
      <AdminNav />
      <div className="mt-6">{children}</div>
    </div>
  );
}
