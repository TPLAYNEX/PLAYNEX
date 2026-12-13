"use client";

import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "./ui";

const TABS = [
  { key: "summary", path: "/admin" },
  { key: "users", path: "/admin/users" },
  { key: "reports", path: "/admin/reports" },
  { key: "activity", path: "/admin/activity" },
  { key: "vision", path: "/admin/vision" },
  { key: "ai", path: "/admin/ai" },
] as const;

export function AdminNav() {
  const t = useTranslations("Admin.tabs");
  const pathname = usePathname();
  return (
    <nav aria-label={t("label")} className="mt-6 overflow-x-auto border-b border-ink/10">
      <ul className="flex min-w-max gap-1">
        {TABS.map((tab) => {
          const active = tab.path === "/admin" ? pathname === tab.path : pathname === tab.path || pathname.startsWith(`${tab.path}/`);
          return (
            <li key={tab.key}>
              <Link
                href={tab.path}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-block border-b-2 px-3 py-2.5 text-sm font-semibold",
                  active ? "border-petrol text-petrol" : "border-transparent text-muted hover:text-ink",
                )}
              >
                {t(tab.key)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
