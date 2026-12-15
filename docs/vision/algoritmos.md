# Algoritmos propios — PuntoLab Vision

Desarrollo original de PuntoLab. Este documento explica cómo se relacionan los datos de entrada con los resultados, para su estudio técnico y de propiedad intelectual. Nada de lo descrito se afirma patentable ni nuevo sin una búsqueda profesional de anterioridades.

## 1. Captura y control de calidad (`metrics.ts › qualityReport`)

- **Entrada:** fotogramas muestreados a 10 por segundo, hasta 120 s. Cada uno con los 33 puntos del cuerpo (coordenadas normalizadas y visibilidad) o vacío si no hay jugador.
- **Fotograma válido:** hombros, caderas, rodillas y tobillos con visibilidad ≥ 0,5.
- **Problemas detectados:**
  - sin jugador;
  - jugador cortado (menos del 60 % de fotogramas válidos);
  - poca visibilidad media (< 0,6);
  - menos de 5 fotogramas por segundo;
  - resolución menor de 480p;
  - duración menor de 5 s.
- **Vídeo utilizable:** al menos 20 fotogramas válidos, jugador detectado y resolución suficiente. Un vídeo no utilizable se evalúa, pero no modifica el plan.

## 2. Del esqueleto a las métricas (`metrics.ts › computeMetrics`)

Las coordenadas se pasan a píxeles para respetar la proporción del vídeo. Cada métrica declara su tipo según el ángulo de cámara:

| Métrica | Cálculo | Tipo |
|---|---|---|
| `knee_flexion_p90` | Percentil 90 de (180° − ángulo cadera-rodilla-tobillo), pierna más flexionada en cada fotograma | Medida de lado; estimada desde detrás (escorzo), con la confianza ×0,6 |
| `stance_width_ratio` | Media de distancia entre tobillos ÷ anchura de hombros | Medida desde detrás o de frente; no evaluable de lado |
| `trunk_lean_mean` | Media del ángulo del segmento cadera→hombros respecto a la vertical | Medida (plano de la cámara) |
| `balance_offset` | Media de \|x cadera − x centro de apoyos\| ÷ longitud del tronco | Estimada (el centro de masas se aproxima por la cadera) |
| `shoulder_turn_p90` | Percentil 90 de arccos(anchura de hombros ÷ anchura máxima), que da el giro por escorzo | Estimada desde detrás o de frente |
| `movement_m_per_min` | Pies proyectados a metros con homografía de 4 esquinas, suavizado con media móvil de 5, descartando saltos de más de 3 m | Medida con calibración; no evaluable sin ella |
| `court_depth_mean` | Media de la distancia al fondo, en metros (homografía) | Medida con calibración |

**Confianza de una métrica** = min(1, fotogramas válidos ÷ 150) × visibilidad media, con los factores de reducción indicados en la tabla.

**Homografía:** sistema lineal 8×8 resuelto por eliminación de Gauss con pivote parcial. Proyecta las 4 esquinas marcadas a un rectángulo de 10 × 10 m (media pista).

## 3. Evaluación (`methodology.ts › evaluate`)

1. **Indicador → puntuación de 0 a 10** según la escala de la metodología:
   - «más es mejor» y «menos es mejor»: malo = 3, bueno = 7, excelente = 10, con interpolación lineal; por debajo de «malo» desciende hasta 0;
   - «rango»: dentro = 10; fuera, 10 − 7 × distancia ÷ tolerancia.
2. **Área** = media ponderada de sus indicadores evaluables.
3. **General** = media ponderada de las áreas evaluables. Lo no evaluable no cuenta, y se informa.
4. **Puntos fuertes:** puntuación ≥ `strengthMin`.
5. **Errores:** puntuación < `issueMax`, ordenados por **prioridad** = impacto (1–5) × (10 − puntuación) ÷ 10 × confianza.

## 4. Plan de entrenamiento y adaptación (`training.ts`)

1. **Focos:** se mantienen los focos no conseguidos del plan anterior y se completan con los errores de mayor prioridad, hasta `focusCount`.
2. **Ejercicios:** los de la biblioteca que trabajan el indicador y encajan con el nivel y la edad del jugador. Se ordenan por cercanía a una dificultad ideal = redondeo(1 + nivel ÷ 2) + ajuste.
3. **Sesiones:** `weeks` × sesiones por semana del perfil. Los ejercicios de los focos se alternan hasta llenar los minutos de cada sesión.
4. **Objetivo medible:** llegar a «bueno» (o a «excelente» si ya se está en bueno), o al rango ideal, en la unidad de la métrica. Reevaluación a los `reevaluateAfterDays`.
5. **Adaptación al reevaluar, por foco:**
   - conseguido si alcanza la puntuación objetivo;
   - progresa (sube la dificultad) si mejora 1 punto o más;
   - más sencillo si empeora 1 punto o más;
   - en otro caso, cambio de variante (evita los ejercicios del plan anterior). Si se hizo menos de la mitad de las sesiones, se indica que se ajusta la carga.

## 5. Lo que todavía no existe (y qué hace falta)

- **Reconocimiento automático de golpes:** conjunto de golpes etiquetados (herramienta ya disponible en Administración) y un modelo de secuencias sobre el esqueleto (Fase 5).
- **Seguimiento de la pelota y táctica con 4 jugadores:** modelos específicos ejecutados en servidor con GPU.
- **Aprendizaje de pesos y relaciones:** ciclos reales de evaluación, plan y reevaluación, con proceso de validación (Fase 8).
