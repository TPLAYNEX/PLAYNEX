-- GNOHUB · 0063 · Laboratorio V3: máximo POR EJECUCIÓN de 0,172 a 0,19 USD (autorizado por José el
-- 18-12-2026 para completar la prueba con todas las imágenes). Solo amplía dos restricciones de tablas
-- del laboratorio; no modifica filas (las autorizaciones ya creadas conservan su importe), funciones,
-- permisos ni nada de V2. Los topes acumulado por golpe (0,30) y conjunto (0,60) los aplica el servidor.

alter table public.vision_lab_v3_authorizations drop constraint if exists vision_lab_v3_authorizations_max_usd_per_stroke_check;
alter table public.vision_lab_v3_authorizations
  add constraint vision_lab_v3_authorizations_max_usd_per_stroke_check check (max_usd_per_stroke > 0 and max_usd_per_stroke <= 0.19);

alter table public.vision_lab_v3_runs drop constraint if exists vision_lab_v3_runs_planned_worst_usd_check;
alter table public.vision_lab_v3_runs
  add constraint vision_lab_v3_runs_planned_worst_usd_check check (planned_worst_usd >= 0 and planned_worst_usd <= 0.19);
