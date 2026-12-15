# Dependencias y licencias de terceros — PuntoLab Vision

| Componente | Uso | Licencia | Notas |
|---|---|---|---|
| `@mediapipe/tasks-vision` 0.10.14 | Estimación de postura en el navegador | Apache-2.0 | Uso comercial permitido. Licencia comprobada en el `package.json` publicado. |
| Modelo `pose_landmarker_lite.task` (Google MediaPipe) | Pesos del modelo de postura | Comprobar en la ficha del modelo antes del lanzamiento | Se descarga del almacenamiento público de Google en el dispositivo del usuario. |
| Supabase (Postgres, Storage) | Base de datos y vídeos privados | Servicio | Región UE (Fráncfort). |
| Resto de PuntoLab | Ver `package.json` de cada paquete | — | — |

Política: no usar modelos o librerías con licencia AGPL o no comercial en el producto sin una licencia comercial. Antes de añadir cualquier dependencia, se apunta aquí.
