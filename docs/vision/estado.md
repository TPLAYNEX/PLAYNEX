# Estado de PuntoLab Vision

## Funciona hoy (Fases 2–4 y base de las 6–8)

- **Perfil Vision:** mano dominante, experiencia, objetivos y disponibilidad semanal.
- **Grabar o elegir vídeo**, ángulo de cámara, consentimientos, y guardado opcional en almacenamiento privado.
- **Esqueleto en el dispositivo** (MediaPipe Pose):
  - control de calidad con avisos claros;
  - calibración de pista con 4 toques;
  - 7 métricas marcadas como medidas, estimadas o no evaluables.
- **Evaluación** con la metodología activa: general, por área y por indicador, con puntos fuertes, errores priorizados, confianza y pruebas.
- **Plan de entrenamiento:**
  - focos priorizados, ejercicios de la biblioteca y sesiones semanales;
  - objetivos medibles y fecha de reevaluación;
  - adaptación automática por reglas en cada nuevo análisis;
  - seguimiento de sesiones con esfuerzo y sensaciones.
- **Historial** y gráfica de evolución.
- **Administración:**
  - metodología con versiones (crear, validar, activar);
  - biblioteca de ejercicios;
  - herramienta de etiquetado de golpes.

## Limitaciones conocidas

- La metodología y los ejercicios de partida son un **borrador sin validar**. Los valores de referencia son provisionales.
- **Un jugador por vídeo:** si hay varios, el modelo sigue al más visible.
- La flexión desde detrás y el giro de hombros son **estimaciones** 2D.
- No hay **reconocimiento de golpes** ni **seguimiento de pelota** todavía.
- El análisis se limita a **120 segundos** por vídeo, para que funcione bien en móviles.
- El modelo se descarga en cada dispositivo la primera vez (unos MB). Necesita un navegador moderno (WebAssembly y WebGL).

## Costes actuales

0 € en servicios. El almacenamiento de vídeos usa el plan gratuito de Supabase (1 GB) mientras haya pocos.

## Próximos pasos

1. José Antonio revisa la metodología: indicadores, valores de referencia, pesos, textos y ejercicios.
2. Grabar los primeros vídeos con el protocolo y comprobar que las medidas coinciden con lo que se ve.
3. Empezar a etiquetar golpes (derecha, revés y bandeja) en vídeos con consentimiento.
4. Fase 5: primer modelo de reconocimiento de golpes cuando haya unos cientos de etiquetas por golpe.

## Golpes (diciembre 2026)

- **Nuevo análisis**: se elige el golpe (o se deja en blanco). Cada golpe tiene una toma obligatoria
  (de espaldas, de lado o de frente) y otras opcionales; todas las tomas se guardan agrupadas.
  Se quitó el campo «Tipo» (entrenamiento/partido).
- **Detección del golpe** (`packages/core/src/vision/strokes.ts`): reglas explicables sobre el esqueleto
  en el momento del impacto (pico de velocidad de la muñeca). Es una **estimación** con confianza ≤ 0,6
  que el jugador confirma o corrige. No distingue salida de pared, bajada de pared ni resto (dependen de
  la pelota): ahí se pide elegir. De lado no se distingue derecha de revés: se dice en vez de adivinar.
- **Informe**: dos opciones, «Pasos para ejecutar el golpe» y «Posición biomecánica» (esqueleto en el
  impacto + comparación con rangos de la guía; de todas las tomas se usa el dato más fiable).
- **Guías** (`vision_stroke_guides`): contenido inicial en **borrador sin validar**; se edita en
  Administración → Vision → Golpes, sin tocar código.

## Memoria, familias de golpes y evaluación del jugador (diciembre 2026)

- **Memoria de metodología** (`vision_knowledge`, Administración → Vision): metodología general, «cómo
  mejorar» por medida y familia, técnica. De aquí salen las explicaciones del análisis y las respuestas.
  Contenido inicial en **borrador** para revisar.
- **¿Quieres aprender hoy?** (`/vision/learn`): responde buscando en la memoria y en las guías de golpes,
  sin IA generativa (`packages/core/src/vision/knowledge.ts`), y añade los datos del jugador sobre los
  golpes de la respuesta. Las preguntas sin respuesta aparecen en Administración para completar la memoria.
  **IA preparada y apagada** (`apps/web/lib/vision-ai.ts`): solo se activa con aprobación del propietario
  (secreto `ANTHROPIC_API_KEY` + `platform_settings.vision_ai.enabled = true`). Es un servicio de pago.
- **30 golpes** en ataque (4), defensa (14) y transición (12). Los 6 golpes de la primera versión quedan
  inactivos («Otros») para no romper análisis antiguos.
- **Global o borrador**: al guardar un análisis se elige; se puede cambiar después. La evaluación global
  (`packages/core/src/vision/global.ts`) usa solo los marcados y se separa por familias. El plan solo se
  crea con análisis del global.
- **Perfil Vision** en dos columnas: perfil + entrenador vinculado | evaluación del jugador.
- **Entrenadores y clubes** (propietario, gestor o entrenador de una organización activa): el jugador los
  vincula por email y ellos suben su metodología personalizada (texto y archivos) en `/vision/coach`.
  Cuando se activen los pagos, se exigirá la suscripción de entrenador/club (`platform_settings.vision_coach_plan`).
- **Posición en 3D** en el impacto (coordenadas en metros de MediaPipe), girable. Análisis antiguos: 2D.
- Se quitó el nombre de la metodología de la evaluación general del informe.

## Área entrenador y análisis por tomas (diciembre 2026)

- **Nuevo análisis**: se suben varias tomas del mismo golpe (de lado **obligatoria**; de espaldas y de
  frente opcionales) y un único botón «Analizar el golpe» las analiza todas. Aviso: cuanto más completo,
  más fiable. Se quitó «Desde dónde se grabó».
- **Vídeo completo, segundo a segundo**: 10 fotogramas por segundo durante todo el vídeo (hasta 5 min).
  Se encuentran **todos los golpes** (`findContacts`), la posición biomecánica es la **media** de todos
  (`contactMetricsAll`) y se guarda la línea de tiempo por segundo (`timeline`) con la evaluación general.
- **Área entrenador** (`/vision/coach`, solo entrenadores/clubes): invita al jugador por email; el jugador
  acepta en su página de Vision. Personaliza **golpe a golpe** los puntos clave y la posición biomecánica
  (`vision_player_stroke_guides`). Los golpes no personalizados siguen la metodología base.
- Se quitaron los desplegables de metodología general/personalizada y el apartado de entrenador del perfil.
- «¿Qué quieres aprender hoy?» sin preguntas sugeridas.

## Metodología del entrenador, fiabilidad y tomas rectas (diciembre 2026)

- **Metodología personalizada del entrenador** (`vision_coach_stroke_guides`): en el Área entrenador,
  cada golpe parte de la base y se pueden añadir, corregir, quitar u ordenar pasos y puntos de posición
  (editor visual). Se aplica a **todos sus alumnos vinculados** en cuanto aceptan la invitación
  (`vision_custom_guide`). Sustituye a la personalización por jugador.
- **Informe**: cada dato de «Datos en los que se basa» tiene un «+» con la explicación sencilla, qué
  significa medido/estimado/no evaluable y su fiabilidad.
- **Fiabilidad**: un dato **estimado con fiabilidad < 40 %** cuenta en proporción a su fiabilidad
  (mínimo 10 %) en la evaluación (`dataWeight`). Los análisis anteriores no se recalculan.
- **Sin mínimo de fotogramas**: basta con que el jugador aparezca entero una vez (con menos fotogramas,
  menor fiabilidad).
- **Tomas rectas**: cuadrícula girable en cada toma; con las esquinas de la pista se endereza sola.
  El análisis se calcula con la toma enderezada (`levelFrames`).
- Al borrar un análisis se borran todas sus tomas y se vuelve a «Nuevo análisis».

## Planes, posición para entrenadores y movimiento del golpe (diciembre 2026)

- **Planes** (`vision_accounts`): gratuito = 3 golpes analizados (no se recuperan al borrar); Pro =
  ilimitado; entrenadores/clubes y equipo PuntoLab = ilimitado. Límite en `platform_settings.vision_limits`.
  El cobro de Pro NO está activado: el plan se asigna en Administración → Vision → Planes.
- **Posición biomecánica** solo para cuentas de entrenador/club y sus alumnos vinculados
  (`vision_position_settings`). El entrenador decide si cuenta en la **nota del golpe**
  (60 % evaluación del vídeo / 40 % posición; `strokeScore`).
- **Prioridad de la metodología del entrenador**: pasos, posición y su propio «cómo corregirlo» tienen
  prioridad sobre la memoria base; lo que no ha personalizado sale de la memoria base.
- **Movimiento del golpe** (`swing.ts`): tiempo de preparación, velocidad en el impacto, amplitud,
  terminación y transferencia del peso (media de todos los golpes) + trayectoria de la muñeca.
  Se pueden usar como medidas con rango en la metodología del entrenador.
- **3D** empieza enderezado y visto como en el vídeo («Como en el vídeo»).

## Objetivos, mecánica del golpe y tomas complementarias (diciembre 2026)

- **Objetivo de cada golpe** (`vision_stroke_guides.objective`, editable también en la metodología del
  entrenador). Nuevas variantes por objetivo: voleas cortada/plana (chancletazo)/de bloqueo/a la reja,
  remates plano/liftado/por tres/por cuatro, globos alto/rápido y dejada (42 golpes activos).
- **Mecánica por paso**: cada paso indica qué articulaciones y músculos se activan, en orden.
- **Metodología v2**: sin «Biomecánica y equilibrio»; área «Mecánica del golpe» con cadena cinética
  (`swing_chain`: cadera → tronco → codo → muñeca), preparación, transferencia y terminación.
- **Tomas complementarias**: una sola evaluación por golpe con la media de las tomas (`mergeTakeMetrics`).
- **Foto del momento del golpe** (bucket privado `vision-frames`) en lugar del muñeco 3D. Se quitó la
  «Evaluación general del vídeo» y el texto «Evaluación del vídeo con la metodología base».
- «¿Qué quieres aprender hoy?» busca también en los objetivos y la mecánica de cada golpe.
