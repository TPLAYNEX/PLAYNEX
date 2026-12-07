import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  // es y en completos; pt, fr e it con las pantallas principales traducidas
  // (lo que falte se muestra en inglés: ver i18n/request.ts).
  locales: ["es", "en", "pt", "fr", "it"],
  defaultLocale: "es",
});

export type Locale = (typeof routing.locales)[number];

/** Nombre de cada idioma en su propio idioma (para el selector). */
export const LOCALE_NAMES: Record<Locale, string> = {
  es: "Español",
  en: "English",
  pt: "Português",
  fr: "Français",
  it: "Italiano",
};
