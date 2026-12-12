import { createClient } from "@supabase/supabase-js";
import type { MetadataRoute } from "next";
import { routing } from "@/i18n/routing";

// Se genera en cada petición: así incluye los clubes y torneos nuevos.
export const dynamic = "force-dynamic";

/** Mapa del sitio para buscadores: páginas públicas, clubes y torneos, en cada idioma. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = process.env.NEXT_PUBLIC_SITE_URL || "https://playnex.tplaynex.workers.dev";
  const paths = ["", "/clubs", "/competitions", "/play", "/rankings", "/americanos", "/signup", "/legal/privacy", "/legal/terms"];

  try {
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
      auth: { persistSession: false },
    });
    const [{ data: clubs }, { data: tournaments }] = await Promise.all([
      db.from("organizations").select("slug").eq("status", "active").limit(1000),
      db.rpc("list_tournaments"),
    ]);
    for (const c of clubs ?? []) paths.push(`/clubs/${c.slug}`);
    for (const t of (tournaments ?? []) as { id: string }[]) paths.push(`/tournaments/${t.id}`);
  } catch {
    // Sin base de datos (p. ej. al compilar) se publican solo las páginas fijas
  }

  return paths.map((p) => ({
    url: `${base}/${routing.defaultLocale}${p}`,
    changeFrequency: p.startsWith("/legal") ? "yearly" : "daily",
    alternates: { languages: Object.fromEntries(routing.locales.map((l) => [l, `${base}/${l}${p}`])) },
  }));
}
