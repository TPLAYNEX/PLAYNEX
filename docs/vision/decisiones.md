# Registro de decisiones — PuntoLab Vision

| Fecha | Decisión | Alternativas | Motivo |
|---|---|---|---|
| 2026-12-07 | Vision es un apartado dentro de PuntoLab (misma cuenta y base de datos) | App y repositorio separados | El propietario gestiona el proyecto en solitario; se reaprovecha la seguridad y las cuentas. Si entra un socio, acuerdo escrito antes de que aporte. |
| 2026-12-07 | El esqueleto se calcula en el dispositivo del jugador | Procesar el vídeo en servidor | Coste 0 € y más privacidad: al servidor solo llegan métricas. |
| 2026-12-07 | Modelo de postura MediaPipe Pose Landmarker (lite), versión 0.10.14 | Modelos de licencia AGPL | Apache 2.0, uso comercial permitido, funciona en el navegador. |
| 2026-12-07 | Cada métrica se marca como medida, estimada o no evaluable | Mostrar siempre un número | Requisito del propietario: no inventar mediciones. Depende del ángulo de cámara y de la calibración. |
| 2026-12-07 | La metodología es configuración JSON con versiones | Reglas en el código | Se puede cambiar sin reprogramar; cada evaluación guarda la versión usada, así que es reproducible. |
| 2026-12-07 | La adaptación del plan es por reglas explícitas | Modelo de aprendizaje desde el principio | No hay datos todavía; no se afirma que «aprende» hasta tener entrenamiento y validación reales (Fase 8). |
| 2026-12-07 | El vídeo solo se guarda si el jugador lo decide; uso para entrenar modelos con consentimiento aparte | Guardar siempre | RGPD (minimización) y coste de almacenamiento. |
| 2026-12-07 | Metodología y ejercicios de partida marcados como «borrador sin validar» | Esperar a tener la metodología definitiva | Permite probar el sistema de punta a punta; el autor de la metodología los sustituye desde Administración. |

## Metodología base = «Guía de objetivos tácticos» (13 dic 2026)

El propietario entregó la guía «Golpes de pádel y variantes · Guía de objetivos tácticos». Desde la
migración `20261213000031_base_methodology_guide.sql`:

- Los 36 golpes activos son los de la guía (derecha y revés por separado), con su nombre y su objetivo
  táctico literal, en el orden de la guía: saque → fondo y defensa → globos y chiquita → voleas →
  dejada → golpes aéreos → remates.
- Quedan inactivos (no se borran) los que la guía no recoge: pared lateral, bajada de pared y
  chiquita con pared. Se pueden reactivar en Administración → Vision.
- El gancho se explica como golpe plano (antes decía «cortando»).
- Las metodologías personalizadas de los entrenadores no cambian.
