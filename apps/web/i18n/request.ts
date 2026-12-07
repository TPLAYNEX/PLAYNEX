import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import { routing } from "./routing";

type Messages = Record<string, unknown>;

/** Mezcla profunda: las traducciones del idioma pisan a las de respaldo. */
function merge(base: Messages, over: Messages): Messages {
  const out: Messages = { ...base };
  for (const [k, v] of Object.entries(over)) {
    const b = out[k];
    out[k] =
      v && typeof v === "object" && !Array.isArray(v) && b && typeof b === "object" && !Array.isArray(b)
        ? merge(b as Messages, v as Messages)
        : v;
  }
  return out;
}

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;

  const own = (await import(`../messages/${locale}.json`)).default as Messages;
  // Los idiomas nuevos se apoyan en el inglés para lo que aún no esté traducido
  const messages = locale === "es" || locale === "en" ? own : merge((await import("../messages/en.json")).default as Messages, own);

  return { locale, messages };
});
