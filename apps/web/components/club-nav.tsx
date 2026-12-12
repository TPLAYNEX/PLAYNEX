"use client";

import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "./ui";

const TABS = [
  { key: "summary", path: "" },
  { key: "agenda", path: "/agenda" },
  { key: "tournaments", path: "/tournaments" },
  { key: "venue", path: "/venue" },
  { key: "courts", path: "/courts" },
  { key: "prices", path: "/prices" },
  { key: "settings", path: "/settings" },
  { key: "tasks", path: "/tasks" },
  { key: "team", path: "/team" },
] as const;

export function ClubNav({ slug }: { slug: string }) {
  const t = useTranslations("ClubPanel.tabs");
  const pathname = usePathname();
  const base = `/club/${slug}`;

  return (
    <nav aria-label={t("label")} className="mt-6 overflow-x-auto border-b border-ink/10">
      <ul className="flex min-w-max gap-1">
        {TABS.map((tab) => {
          const href = `${base}${tab.path}`;
          const active = tab.path === "" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
          return (
            <li key={tab.key}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-block border-b-2 px-3 py-2.5 text-sm font-semibold",
                  active ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink",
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
