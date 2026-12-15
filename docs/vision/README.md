# PuntoLab Vision — documentación técnica

Apartado de PuntoLab que analiza a un jugador a partir de vídeos de móvil y genera un plan de entrenamiento que se adapta a su evolución.

Estudio de la Fase 1 (aprobado el 7 de diciembre de 2026): documento «PuntoLab Vision — Fase 1: estudio técnico y arquitectura».

| Documento | Contenido |
|---|---|
| [decisiones.md](decisiones.md) | Registro de decisiones de diseño, con fecha y motivo |
| [algoritmos.md](algoritmos.md) | Algoritmos propios: del esqueleto a las métricas, a la evaluación y al plan |
| [licencias.md](licencias.md) | Dependencias y modelos de terceros, con su licencia |
| [aportaciones.md](aportaciones.md) | Registro de aportaciones y autoría |
| [estado.md](estado.md) | Qué funciona hoy, limitaciones conocidas, costes y próximos pasos |

Código:

- `packages/core/src/vision/`: geometría, métricas, evaluación y entrenamiento, con sus pruebas.
- `supabase/migrations/…0015_vision.sql` y `…0016_vision_seed.sql`: tablas, seguridad, almacenamiento privado y metodología de partida.
- `apps/web/components/vision/` y `apps/web/app/[locale]/vision/`: analizador en el dispositivo y pantallas del jugador.
- `apps/web/app/[locale]/admin/vision/`: metodología, ejercicios y etiquetado.
