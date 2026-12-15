# Expansión (fase 10)

## Idiomas

| Idioma | Estado |
|---|---|
| Español (`es`) | Completo (idioma principal) |
| Inglés (`en`) | Completo |
| Portugués (`pt`), francés (`fr`), italiano (`it`) | Pantallas principales traducidas: inicio, registro, entrada, nivel, clubes, reservas, rankings. El resto se muestra en inglés hasta traducirlo. |

El selector de idioma está al pie de cada página y mantiene la página en la que estás.

**Añadir o completar un idioma:** crear o ampliar `apps/web/messages/<código>.json` con las mismas claves que `en.json` y añadir el código en `apps/web/i18n/routing.ts`. Lo que falte se muestra en inglés automáticamente.

## App móvil

- **Ya disponible:** PuntoLab se puede instalar desde el navegador del móvil (en Android, «Instalar app»; en iPhone, Compartir → «Añadir a pantalla de inicio»). Tiene icono, pantalla completa y accesos directos (Reservar, Partidos, Torneos).
- **Para publicar en las tiendas** hacen falta las cuentas de desarrollador: Apple (99 $ al año) y Google Play (25 € una vez). Con ellas se empaqueta la misma web como app nativa: Trusted Web Activity en Android y Capacitor en iPhone. No hay que reescribir la web.

## Otros deportes

Cada pista, reserva, partido, torneo y americano ya lleva su deporte (`sport_id`). Tenis y pickleball están dados de alta pero **desactivados**. Para activar uno hay que:

1. Revisar las reglas que cambian: tenis individual, marcador de tenis, cuestionario de nivel propio.
2. Poner `is_active = true` en la tabla `sports` (con una migración nueva).
3. Permitir elegir el deporte al crear pistas, partidos y torneos.

## Otros países

Cada club guarda su país, zona horaria y moneda. Las horas se muestran siempre en la hora local del club y el dinero en su moneda. Para abrir un país nuevo solo hace falta:

- revisar los textos legales para ese país;
- comprobar que Stripe opera allí, cuando se activen los pagos.

## Buscadores

La web publica `sitemap.xml` (con clubes y torneos en todos los idiomas) y `robots.txt`. Esto ayuda a que Google encuentre las páginas públicas.

Cuando haya dominio propio, hay que poner su dirección en `NEXT_PUBLIC_SITE_URL`.
