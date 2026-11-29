# 0001 · Stack tecnológico

- Fecha: 2026-11-29
- Estado: aprobada por el propietario

## Decisión

Next.js + TypeScript (web y PWA), Supabase (PostgreSQL) en región UE, Cloudflare para el hosting, Stripe Connect para pagos, monorepo con pnpm y Turborepo. App nativa con Expo en la fase 10.

## Motivos

- Coste inicial 0 € con planes gratuitos; primer gasto fijo (Supabase Pro) solo con clubes reales.
- Sin dependencia de un único proveedor: PostgreSQL estándar y migraciones SQL versionadas.
- Cloudflare frente a Vercel: el plan gratuito de Vercel no permite uso comercial.
- Páginas públicas de clubes indexables en buscadores (Next.js).

## Consecuencias

- La seguridad se implementa en la base de datos (RLS) y se prueba automáticamente.
- Antes del primer club real hay que pasar Supabase a Pro (copias diarias y sin pausas por inactividad).
