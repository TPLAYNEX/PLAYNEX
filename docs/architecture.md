# Arquitectura de PuntoLab

Documento completo (decisiones, base de datos, módulos, costes, fases y riesgos):
https://claude.ai/artifact/PCEErHLKujmQv53yMjb1Yr

## Resumen

- **Monolito modular**: una aplicación Next.js dividida en módulos (cuentas, clubes, reservas, pagos, comunidad, competiciones, rankings, administración) sobre una única base de datos PostgreSQL.
- **Supabase** (región UE): PostgreSQL, autenticación, archivos y tiempo real. Todo cambio de base de datos es una migración SQL en `supabase/migrations`.
- **Seguridad en la base de datos**: RLS en todas las tablas; pruebas automáticas en `supabase/tests`.
- **Cloudflare** para alojar la web (plan gratuito con uso comercial permitido).
- **Stripe Connect** para pagos (fase 5).
- **Multideporte e internacional desde el diseño**: deporte en cada entidad, zona horaria y moneda por organización, fechas en UTC, dinero en céntimos.

## Fases

1. Base técnica ✓
2. Registro de jugadores y clubes ✓
3. Gestión de clubes, pistas, horarios y disponibilidad ✓
4. Reservas (piloto con un club real) ✓
5. Pagos (preparado, apagado hasta tener Stripe)
6. Partidos abiertos y comunidad ✓
7. Torneos y competiciones ✓
8. Ligas, rankings y estadísticas ✓
9. Panel de administración general ✓
10. Funcionalidades avanzadas y expansión internacional ✓
