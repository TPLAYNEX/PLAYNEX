# Estado de PLAYNEX Vision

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
