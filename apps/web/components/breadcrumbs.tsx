"use client";

import { useTranslations } from "next-intl";
import { Link, usePathname, useRouter } from "@/i18n/navigation";

// Páginas sin ruta arriba: la portada y las de entrar o registrarse
const HIDDEN = new Set(["/", "/login", "/signup", "/forgot-password"]);
const ID = /^[0-9a-f-]{36}$/i;
// Tramos de la ruta que no son una página (se muestran sin enlace)
const NO_PAGE = new Set(["/club", "/legal", "/players", "/vision/analysis", "/admin/vision/label", "/academy/trainings", "/academy/players"]);

/**
 * Ruta en la que estás («Vision › Mi perfil») y botón «Atrás», en todas las páginas internas.
 * Cada tramo de la ruta es un enlace para volver a ese punto.
 */
export function Breadcrumbs() {
  const t = useTranslations("Crumbs");
  const pathname = usePathname();
  const router = useRouter();
  if (HIDDEN.has(pathname)) return null;
  const parts = pathname.split("/").filter(Boolean);
  if (!parts.length) return null;

  const label = (seg: string, i: number) => {
    if (ID.test(seg)) return t("detail");
    if (t.has(seg)) return t(seg);
    // Nombres propios (club, etc.): «green-sport-guadix» → «Green sport guadix»
    const text = decodeURIComponent(seg).replace(/-/g, " ");
    return i > 0 ? text.charAt(0).toUpperCase() + text.slice(1) : text;
  };
  const crumbs = parts.map((seg, i) => ({ href: `/${parts.slice(0, i + 1).join("/")}`, text: label(seg, i) }));
  const parent = [...crumbs].slice(0, -1).reverse().find((c) => !NO_PAGE.has(c.href))?.href ?? "/";

  return (
    <div className="border-b border-ink/5 bg-surface/70">
      <nav aria-label={t("aria")} className="mx-auto flex max-w-5xl items-center gap-3 overflow-x-auto px-6 py-2 text-sm">
        <button
          type="button"
          onClick={() => (window.history.length > 1 ? router.back() : router.push(parent))}
          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-mist px-3 py-1 font-bold text-brand-dark ring-1 ring-brand/40 hover:bg-brand/20"
          data-testid="back-button"
        >
          <svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor" aria-hidden="true">
            <path d="M12.7 4.3a1 1 0 0 1 0 1.4L8.4 10l4.3 4.3a1 1 0 0 1-1.4 1.4l-5-5a1 1 0 0 1 0-1.4l5-5a1 1 0 0 1 1.4 0z" />
          </svg>
          {t("back")}
        </button>
        <ol className="flex min-w-0 items-center gap-1 whitespace-nowrap text-muted">
          <li>
            <Link href="/" className="hover:text-ink hover:underline">{t("home")}</Link>
          </li>
          {crumbs.map((c, i) => (
            <li key={c.href} className="flex items-center gap-1">
              <span aria-hidden="true">›</span>
              {i === crumbs.length - 1 || NO_PAGE.has(c.href) ? (
                <span className={i === crumbs.length - 1 ? "font-semibold text-ink" : undefined} aria-current={i === crumbs.length - 1 ? "page" : undefined}>{c.text}</span>
              ) : (
                <Link href={c.href} className="hover:text-ink hover:underline">{c.text}</Link>
              )}
            </li>
          ))}
        </ol>
      </nav>
    </div>
  );
}
