# PuntoLab — instrucciones para Claude

Plataforma internacional de pádel (multideporte en el futuro). Propietario: José (no es desarrollador; explicar en español, sin jerga, paso a paso).

## Reglas del proyecto

- Idioma: código, tablas y columnas en inglés; textos de interfaz en `apps/web/messages/*.json` (es, en); documentación y comentarios en español.
- Base de datos: todo cambio es una migración nueva en `supabase/migrations` (nunca editar una ya aplicada en producción). Toda tabla nueva lleva RLS y pruebas en `supabase/tests/database`.
- Fechas en UTC (`timestamptz`); dinero en céntimos (`integer`/`bigint`) con su moneda ISO; cada entidad deportiva lleva `sport_id`.
- Las funciones de permisos viven en el esquema `private` (`security definer`, `search_path = ''`).
- La lógica de negocio va en `packages/core`, no en componentes de la web.
- Roles en `packages/core/src/accounts/roles.ts` deben coincidir con los enums SQL.
- Next.js 16 en Cloudflare (OpenNext): usar `middleware.ts` (Edge), no `proxy.ts` (Node, experimental en OpenNext).
- Antes de dar algo por terminado: `pnpm typecheck`, `pnpm test`, `pnpm db:test` (o comprobar GitHub Actions).
- Nada de servicios de pago sin aprobación explícita del propietario.
