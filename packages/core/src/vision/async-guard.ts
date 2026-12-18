/**
 * GNOHUB V3 · esperas con LÍMITE y CANCELACIÓN para la extracción en el navegador (sin dependencias del
 * DOM: vale cualquier EventTarget). Ninguna espera puede quedarse colgada: o llega el evento, o salta el
 * tiempo de ese paso, o el límite total, o el usuario cancela; y siempre se quitan los escuchadores.
 */
export class Cancelled extends Error {
  constructor() {
    super("cancelado");
    this.name = "Cancelled";
  }
}
export class TimedOut extends Error {
  readonly step: string;
  constructor(step: string) {
    super(`tiempo agotado: ${step}`);
    this.name = "TimedOut";
    this.step = step;
  }
}
export class StepFailed extends Error {
  readonly step: string;
  constructor(step: string, why: string) {
    super(`${step}: ${why}`);
    this.name = "StepFailed";
    this.step = step;
  }
}

/** Espera el primero de `ok`; falla con `fail`, al agotar `timeoutMs` o si se cancela. */
export function waitEvent(target: EventTarget, ok: string[], o: { timeoutMs: number; step: string; signal?: AbortSignal; fail?: string[] }): Promise<Event> {
  return new Promise((resolve, reject) => {
    if (o.signal?.aborted) return reject(new Cancelled());
    const fail = o.fail ?? [];
    const cleanup = () => {
      clearTimeout(timer);
      ok.forEach((e) => target.removeEventListener(e, onOk));
      fail.forEach((e) => target.removeEventListener(e, onFail));
      o.signal?.removeEventListener("abort", onAbort);
    };
    const onOk = (e: Event) => (cleanup(), resolve(e));
    const onFail = (e: Event) => (cleanup(), reject(new StepFailed(o.step, e.type)));
    const onAbort = () => (cleanup(), reject(new Cancelled()));
    const timer = setTimeout(() => (cleanup(), reject(new TimedOut(o.step))), o.timeoutMs);
    ok.forEach((e) => target.addEventListener(e, onOk));
    fail.forEach((e) => target.addEventListener(e, onFail));
    o.signal?.addEventListener("abort", onAbort);
  });
}

/** Una promesa cualquiera con límite de tiempo y cancelación (la promesa original no se detiene sola). */
export function withTimeout<T>(p: Promise<T>, ms: number, step: string, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) return reject(new Cancelled());
    const onAbort = () => (clearTimeout(timer), reject(new Cancelled()));
    const timer = setTimeout(() => (signal?.removeEventListener("abort", onAbort), reject(new TimedOut(step))), ms);
    signal?.addEventListener("abort", onAbort);
    p.then(
      (v) => (clearTimeout(timer), signal?.removeEventListener("abort", onAbort), resolve(v)),
      (e) => (clearTimeout(timer), signal?.removeEventListener("abort", onAbort), reject(e)),
    );
  });
}

/**
 * Vigilancia de INACTIVIDAD: corta solo si no hay progreso durante `idleMs` (cada paso completado
 * reinicia el plazo). Una extracción lenta pero que avanza nunca se trunca.
 */
export function idleWatch(idleMs: number, now: () => number = () => Date.now()) {
  let last = now();
  return {
    touch: () => void (last = now()),
    guard(step: string, stepMs: number, signal?: AbortSignal): number {
      if (signal?.aborted) throw new Cancelled();
      const left = last + idleMs - now();
      if (left <= 0) throw new TimedOut(`sin progreso (${step})`);
      return Math.min(stepMs, left);
    },
  };
}

/**
 * ¿Es este aviso de «fotograma mostrado» el de la búsqueda ACTUAL? Se descartan los avisos de una
 * búsqueda anterior (otra generación) y los fotogramas que no pueden corresponder al instante pedido
 * (posteriores al pedido o más de `maxBackS` antes). No relaja ninguna tolerancia: solo evita aceptar
 * un fotograma viejo que el navegador tenía pendiente de mostrar.
 */
export function isFreshFrame(o: { gen: number; currentGen: number; mediaTime: number; seekS: number; maxBackS?: number }): boolean {
  return o.gen === o.currentGen && o.mediaTime <= o.seekS + 0.002 && o.mediaTime >= o.seekS - (o.maxBackS ?? 0.25);
}

/** Límite TOTAL de una operación: se comprueba antes de cada paso y da el tiempo que queda a cada espera. */
export function deadline(totalMs: number, now: () => number = () => Date.now()) {
  const end = now() + totalMs;
  return {
    left: () => Math.max(0, end - now()),
    /** Lanza si ya no queda tiempo o si se canceló; devuelve el tiempo para el paso (≤ `stepMs`). */
    guard(step: string, stepMs: number, signal?: AbortSignal): number {
      if (signal?.aborted) throw new Cancelled();
      const left = end - now();
      if (left <= 0) throw new TimedOut(`límite total (${step})`);
      return Math.min(stepMs, left);
    },
  };
}

/**
 * Correspondencia VISUAL entre dos miniaturas en escala de grises (mismo tamaño): correlación normalizada
 * (−1…1), insensible a brillo y contraste globales. Se usa para comprobar que un vídeo local es el del
 * análisis comparando su fotograma del impacto con la imagen del impacto guardada.
 */
export function visualCorrelation(a: ArrayLike<number>, b: ArrayLike<number>): number | null {
  if (a.length !== b.length || a.length < 16) return null;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < a.length; i++) {
    ma += a[i]!;
    mb += b[i]!;
  }
  ma /= a.length;
  mb /= b.length;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]! - ma;
    const y = b[i]! - mb;
    num += x * y;
    da += x * x;
    db += y * y;
  }
  if (da < 1e-9 || db < 1e-9) return null; // imagen plana: no se puede comparar
  return num / Math.sqrt(da * db);
}

/** Umbral PROVISIONAL: por debajo, el vídeo no corresponde (o no se puede afirmar) y se bloquea la evaluación. */
export const VISUAL_MATCH_MIN = 0.6;
export type MatchVerdict = { ok: boolean; reason: string };
export function visualVerdict(corr: number | null): MatchVerdict {
  if (corr === null) return { ok: false, reason: "no se pudo comparar con la imagen del impacto guardada" };
  if (corr >= VISUAL_MATCH_MIN) return { ok: true, reason: `coincide con la imagen del impacto guardada (correlación ${corr.toFixed(2)})` };
  return { ok: false, reason: `no coincide con la imagen del impacto guardada (correlación ${corr.toFixed(2)} < ${VISUAL_MATCH_MIN})` };
}
