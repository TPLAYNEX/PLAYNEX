# PuntoLab

Plataforma internacional de pádel: reservas de pistas, gestión de clubes, partidos abiertos, torneos, ligas y rankings.

Propiedad privada. Todos los derechos reservados.

**Web publicada (pruebas):** https://playnex.tplaynex.workers.dev

## Estado

- **Fase 1 — Base técnica ✓** Estructura, base de datos inicial, seguridad por filas (RLS) con pruebas automáticas, web en español e inglés.
- **Fase 2 — Registro ✓** Cuentas de jugador (con consentimientos RGPD y tutor para menores de 14), login y recuperación de contraseña, nivel inicial 0–7, alta de clubes con verificación y panel de administración.

- **Fase 3 — Gestión del club ✓** Panel del club (sede, horario y cierres, pistas, tarifas, ajustes de reserva y cancelación, equipo con roles) y página pública de cada club verificado.
- **Fase 4 — Reservas ✓** Disponibilidad por día y duración, reserva con precio calculado en el servidor, sin solapes garantizado por la base de datos, «Mis reservas» con cancelación según la política del club, y agenda del club con reservas manuales y bloqueos. Pago en el club.
- **Fase 6 — Partidos y comunidad ✓** Partidos abiertos (en una pista reservada en PuntoLab o en otro sitio) con rango de nivel, equipos, resultado anotado por un equipo y confirmado por el otro, nivel dinámico tipo Elo, ficha de jugador con evolución y directorio de clubes.
- **Fase 7 — Torneos ✓** El club crea torneos con categorías (nivel, plazas, inscripción, formato), las parejas se inscriben con el email de su compañero, cuadro automático (grupos + fase final o eliminatoria con cabezas de serie y byes), horario automático por pistas, resultados con avance solo en el cuadro y página pública con clasificaciones.
- **Fase 8 — Ligas, americanos, rankings y estadísticas ✓** Ligas por jornadas (todos contra todos, una por semana), americanos con invitados sin cuenta y clasificación por puntos, rankings públicos por nivel y por puntos de torneo, ficha de jugador con % de victorias, títulos y parejas habituales, y estadísticas del club (reservas, ingresos, ocupación, horas punta).
- **Fase 9 — Panel de administración ✓** Métricas de la plataforma, verificación de clubes, buscador de usuarios con suspensión de cuentas, nivel verificado y roles (soporte, finanzas, superadministrador), incidencias enviadas por los usuarios desde jugadores, clubes, partidos, torneos y americanos, y registro de actividad.
- **Fase 5 — Pagos (preparados, apagados)** Estructura completa para Stripe Connect (interruptor general, cuenta de cobro por club, registro de pagos, comisión, devoluciones y avisos firmados). Se activa siguiendo [docs/PAGOS.md](docs/PAGOS.md) cuando haya cuenta de Stripe.
- **Fase 10 — Expansión ✓** Cinco idiomas (es y en completos; pt, fr e it con las pantallas principales y respaldo en inglés), selector de idioma, app instalable desde el móvil con accesos directos, mapa del sitio y robots para buscadores, y tenis y pickleball preparados y desactivados. Detalles en [docs/EXPANSION.md](docs/EXPANSION.md).
- **PuntoLab Vision** (apartado nuevo): análisis de vídeo en el propio móvil (esqueleto con MediaPipe), métricas marcadas como medidas, estimadas o no evaluables, evaluación con metodología configurable por versiones, plan de entrenamiento que se adapta a cada nueva evaluación, y administración de metodología, ejercicios y etiquetado de golpes. Documentación en [docs/vision](docs/vision/README.md).

Las pruebas automáticas (GitHub Actions) incluyen un recorrido completo en navegador: registro → nivel → alta de club → verificación → login.

Plan completo: ver [`docs/architecture.md`](docs/architecture.md).

## Estructura

```text
apps/web/            Web Next.js (PWA): página pública y, más adelante, paneles
packages/core/       Lógica de negocio compartida (roles y permisos)
packages/validation/ Reglas de validación compartidas (Zod)
packages/config/     Configuración compartida de TypeScript
supabase/            Migraciones SQL, datos base y pruebas de seguridad
docs/                Arquitectura, decisiones y guía de puesta en marcha
```

## Arrancar en local

Guía paso a paso en [`docs/SETUP.md`](docs/SETUP.md). Resumen:

```bash
pnpm install
pnpm db:start        # necesita Docker Desktop abierto
pnpm dev             # http://localhost:3000
```

## Comandos

| Comando | Qué hace |
| --- | --- |
| `pnpm dev` | Arranca la web en local |
| `pnpm build` | Compila la web |
| `pnpm typecheck` | Comprueba los tipos de todo el proyecto |
| `pnpm test` | Pruebas unitarias |
| `pnpm db:start` / `pnpm db:stop` | Arranca o para la base de datos local |
| `pnpm db:reset` | Recrea la base de datos local desde las migraciones |
| `pnpm db:test` | Pruebas de seguridad de la base de datos |

Cada cambio que llega a GitHub ejecuta automáticamente todas las pruebas (pestaña **Actions**).

## Publicación

Cada cambio en `main` que pasa todas las pruebas se publica solo (workflow **Publicar**):
aplica las migraciones nuevas en Supabase y despliega la web en Cloudflare Workers.

Herramientas de soporte (GitHub → Actions → *Run workflow*):

| Workflow | Para qué |
| --- | --- |
| Crear super administrador | Crea una cuenta confirmada con rol `super_admin` |
| Poner contraseña provisional | Da acceso a una cuenta sin depender del email |
| Ajustes de registro | Activa/desactiva la confirmación por email |
| Diagnóstico de emails | Comprueba si Supabase envió un email a una cuenta |
| Claves de Supabase | Lista claves o elimina una clave secreta comprometida |
