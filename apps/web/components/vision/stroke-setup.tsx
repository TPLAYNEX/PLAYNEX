"use client";

import {
  cameraPosition,
  cameraSide,
  executionSide,
  firstMeters,
  OBSERVABILITY,
  parsePerspective,
  PERSPECTIVES,
  perspectiveFactor,
  perspectiveLimits,
  recommendedFps,
  STROKE_GROUPS,
  strokeCode,
  VARIANTS,
  variantNeeds,
  variantOf,
  type BiomechVar,
  type BodySide,
  type ExecutionSide,
  type Laterality,
  type Perspective,
} from "@playnex/core";
import { useTranslations } from "next-intl";
import { Field, Select } from "@/components/ui";

/** Perfil de golpe que llega de la base de conocimiento (memoria biomecánica). */
export type SetupProfile = {
  profile_no: number;
  title: string;
  objective: string;
  perspective: string;
  camera_distance: string;
  camera_height: string;
  analysis_priority: string;
};
/** Lo que usa el motor de cada golpe (de la configuración activa): variables, familia, nº de reglas. */
export type EngineSpec = { family: string; weightsGroup: string; variables: BiomechVar[]; ranges: number; rules: number; backswing: string | null };

export type SetupValue = {
  profile: number | null;
  side: ExecutionSide | null;
  kind: "open" | "closed" | null;
  laterality: Laterality | null;
  perspective: Perspective | null;
  cameraSide: BodySide | null;
  /** El jugador ha cambiado la perspectiva preferente o el lado propuesto. */
  customized: boolean;
};

export const emptySetup = (laterality: Laterality | null): SetupValue => ({ profile: null, side: null, kind: null, laterality, perspective: null, cameraSide: null, customized: false });

/** Golpe del motor y plan de grabación que salen de la selección (null si falta algo obligatorio). */
export function resolveSetup(v: SetupValue, profiles: SetupProfile[]) {
  if (!v.profile || !v.laterality) return null;
  const stroke = strokeCode(v.profile, v.side, v.kind);
  if (!stroke) return null;
  const prof = profiles.find((p) => p.profile_no === v.profile) ?? null;
  const pref = parsePerspective(prof?.perspective ?? "90°");
  const side = executionSide(stroke);
  const deg = v.perspective ?? pref.deg;
  const camSide = deg === 0 || deg === 180 ? null : (v.cameraSide ?? cameraSide({ deg, sideRule: pref.sideRule === "any" ? "execution" : pref.sideRule }, v.laterality, side));
  return { stroke, profile: prof, preferred: pref, perspective: deg, cameraSide: camSide, executionSide: side };
}

export function StrokeSetup({
  value,
  onChange,
  profiles,
  engine,
  disabled,
}: {
  value: SetupValue;
  onChange: (v: SetupValue) => void;
  profiles: SetupProfile[];
  engine: Record<string, EngineSpec>;
  disabled: boolean;
}) {
  const t = useTranslations("Vision.setup");
  const ts = useTranslations("Vision.admin.strokes");
  const set = (p: Partial<SetupValue>) => onChange({ ...value, ...p });
  const needs = value.profile ? variantNeeds(value.profile) : { side: false, kind: false };
  const r = resolveSetup(value, profiles);
  const spec = r ? (engine[r.stroke] ?? null) : null;
  const limits = r && spec ? perspectiveLimits(spec.variables, r.perspective) : null;
  const factor = r ? perspectiveFactor(r.perspective, r.preferred.deg) : 1;
  const fps = value.profile ? recommendedFps(value.profile) : null;
  const titleOf = (n: number) => profiles.find((p) => p.profile_no === n)?.title ?? ts((variantOf(n)?.strokes[0]?.stroke ?? "derecha") as "derecha");

  return (
    <section className="space-y-4 rounded-2xl border border-brand/30 bg-surface p-4 shadow-sm" data-testid="stroke-setup">
      <h2 className="text-lg font-black text-petrol">{t("title")}</h2>
      {!profiles.length ? <p className="rounded-xl bg-amber-50 p-2 text-sm text-amber-900">{t("noKnowledge")}</p> : null}

      <Field label={t("stroke")} htmlFor="setup-stroke" hint={t("strokeHint")}>
        <Select
          id="setup-stroke"
          required
          disabled={disabled}
          value={value.profile ?? ""}
          onChange={(e) => set({ profile: e.target.value ? Number(e.target.value) : null, side: null, kind: null, perspective: null, cameraSide: null, customized: false })}
        >
          <option value="">{t("pickStroke")}</option>
          {STROKE_GROUPS.map((g) => (
            <optgroup key={g} label={t(`groups.${g}`)}>
              {VARIANTS.filter((v) => v.group === g).map((v) => (
                <option key={v.profile} value={v.profile}>
                  {titleOf(v.profile)}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
      </Field>

      {needs.side ? (
        <fieldset className="space-y-1" data-testid="setup-side">
          <legend className="text-sm font-semibold">{t("side")}</legend>
          <div className="flex gap-2">
            {(["forehand", "backhand"] as const).map((s) => (
              <button key={s} type="button" disabled={disabled} onClick={() => set({ side: s, cameraSide: null, customized: false })} className={`rounded-full px-4 py-1.5 text-sm font-bold ${value.side === s ? "bg-petrol text-brand-ink" : "bg-mist"}`}>
                {t(`sides.${s}`)}
              </button>
            ))}
          </div>
        </fieldset>
      ) : null}
      {needs.kind ? (
        <fieldset className="space-y-1" data-testid="setup-kind">
          <legend className="text-sm font-semibold">{t("kind")}</legend>
          <div className="flex gap-2">
            {(["open", "closed"] as const).map((k) => (
              <button key={k} type="button" disabled={disabled} onClick={() => set({ kind: k })} className={`rounded-full px-4 py-1.5 text-sm font-bold ${value.kind === k ? "bg-petrol text-brand-ink" : "bg-mist"}`}>
                {t(`kinds.${k}`)}
              </button>
            ))}
          </div>
        </fieldset>
      ) : null}

      <fieldset className="space-y-1" data-testid="setup-laterality">
        <legend className="text-sm font-semibold">{t("laterality")}</legend>
        <div className="flex gap-2">
          {(["right", "left"] as const).map((l) => (
            <button key={l} type="button" disabled={disabled} onClick={() => set({ laterality: l, cameraSide: null })} className={`rounded-full px-4 py-1.5 text-sm font-bold ${value.laterality === l ? "bg-petrol text-brand-ink" : "bg-mist"}`}>
              {t(`lateralities.${l}`)}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted">{t("lateralityHint")}</p>
      </fieldset>

      {r ? (
        <div className="space-y-3 rounded-xl bg-mist/60 p-3" data-testid="setup-plan">
          <p className="text-sm">
            <b>{t("executionSide")}</b> {t(`sides.${r.executionSide}`)} · {t("bodySide", { side: t(`bodySides.${r.executionSide === "forehand" ? value.laterality : value.laterality === "right" ? "left" : "right"}`) })}
          </p>
          <fieldset className="space-y-1">
            <legend className="text-sm font-semibold">{t("perspective")}</legend>
            <div className="flex flex-wrap gap-1.5">
              {PERSPECTIVES.map((p) => (
                <button
                  key={p}
                  type="button"
                  disabled={disabled}
                  onClick={() => set({ perspective: p, customized: p !== r.preferred.deg || value.customized })}
                  className={`rounded-full px-3 py-1 text-xs font-bold ${r.perspective === p ? "bg-petrol text-brand-ink" : "bg-surface"}`}
                  data-testid={`setup-persp-${p}`}
                >
                  {t(`perspectives.${p}`)}
                  {p === r.preferred.deg ? ` · ${t("preferred")}` : ""}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted">{t("perspectiveHint", { text: r.preferred.text })}</p>
          </fieldset>
          {r.perspective !== 0 && r.perspective !== 180 ? (
            <fieldset className="space-y-1">
              <legend className="text-sm font-semibold">{t("cameraSide")}</legend>
              <div className="flex gap-2">
                {(["left", "right"] as const).map((s) => (
                  <button key={s} type="button" disabled={disabled} onClick={() => set({ cameraSide: s, customized: true })} className={`rounded-full px-3 py-1 text-xs font-bold ${r.cameraSide === s ? "bg-petrol text-brand-ink" : "bg-surface"}`}>
                    {t(`bodySides.${s}`)}
                  </button>
                ))}
              </div>
            </fieldset>
          ) : null}

          <CameraDiagram perspective={r.perspective} side={r.cameraSide} distance={firstMeters(r.profile?.camera_distance ?? "3–4 m")} />

          <ul className="space-y-1 text-sm">
            <li>
              <b>{t("distance")}</b> {r.profile?.camera_distance || "—"} · <b>{t("height")}</b> {r.profile?.camera_height || "—"}
            </li>
            {fps ? (
              <li>
                <b>{t("fps")}</b> {t("fpsValue", { preferred: fps.preferred, minimum: fps.minimum })}
              </li>
            ) : null}
            <li>
              <b>{t("framing")}</b> {t("framingText")}
            </li>
            {r.profile?.analysis_priority ? (
              <li>
                <b>{t("priority")}</b> {r.profile.analysis_priority}
              </li>
            ) : null}
          </ul>

          {limits && (limits.none.length || limits.limited.length || factor < 1) ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900" data-testid="setup-limits">
              {r.perspective !== r.preferred.deg ? <p className="font-bold">{t("altWarning", { pct: Math.round(factor * 100) })}</p> : null}
              {limits.none.length ? <p>{t("notEvaluable", { list: limits.none.map((v) => t(`vars.${v}`)).join(", ") })}</p> : null}
              {limits.limited.length ? <p>{t("limited", { list: limits.limited.map((v) => t(`vars.${v}`)).join(", ") })}</p> : null}
            </div>
          ) : null}

          {spec ? (
            <p className="text-xs text-muted" data-testid="setup-engine">
              {t("engineLoaded", { stroke: ts(r.stroke as "derecha"), family: t(`families.${spec.family}` as "families.explosive"), vars: spec.ranges, rules: spec.rules })}
              {spec.backswing ? ` ${t("backswing", { b: spec.backswing })}` : ""}
            </p>
          ) : (
            <p className="text-xs text-muted">{t("engineMissing")}</p>
          )}
          {r.profile?.objective ? (
            <p className="text-xs">
              <b>{t("objective")}</b> {r.profile.objective}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/** Dibujo desde arriba: la red arriba, el jugador mirando a la red y el móvil donde hay que ponerlo. */
function CameraDiagram({ perspective, side, distance }: { perspective: Perspective; side: BodySide | null; distance: number }) {
  const t = useTranslations("Vision.setup");
  const pos = cameraPosition(perspective, side, distance);
  const S = 22; // px por metro
  const cx = 160, cy = 120;
  const px = cx + pos.x * S;
  const py = cy + pos.y * S;
  return (
    <svg viewBox="0 0 320 240" className="w-full max-w-sm rounded-xl bg-surface" role="img" aria-label={t("diagram")} data-testid="setup-diagram">
      <line x1={10} x2={310} y1={14} y2={14} stroke="#0D4C5A" strokeWidth={3} strokeDasharray="6 4" />
      <text x={160} y={10} textAnchor="middle" fontSize={9} fill="#0D4C5A">
        {t("net")}
      </text>
      {/* Jugador: mira a la red; la mano dominante no cambia el 0°/90°/180° */}
      <circle cx={cx} cy={cy} r={12} fill="#0E9E92" />
      <path d={`M${cx} ${cy - 12} L${cx - 6} ${cy - 24} L${cx + 6} ${cy - 24} Z`} fill="#0E9E92" />
      <text x={cx - 26} y={cy + 4} textAnchor="end" fontSize={9} fill="#64748b">
        {t("leftShort")}
      </text>
      <text x={cx + 26} y={cy + 4} fontSize={9} fill="#64748b">
        {t("rightShort")}
      </text>
      <line x1={cx} y1={cy} x2={px} y2={py} stroke="#94a3b8" strokeDasharray="3 3" />
      <rect x={px - 8} y={py - 12} width={16} height={24} rx={3} fill="#0a1f24" />
      <circle cx={px} cy={py - 6} r={2.5} fill="#3EF0B0" />
      <text x={(cx + px) / 2 + 6} y={(cy + py) / 2 - 4} fontSize={9} fill="#0a1f24">
        {perspective}° · {distance.toLocaleString("es", { maximumFractionDigits: 1 })} m
      </text>
    </svg>
  );
}

/** Variables observables desde una perspectiva (para mostrar en el informe y en el panel). */
export const observableFrom = (vars: BiomechVar[], p: Perspective) => vars.filter((v) => OBSERVABILITY[v][p] !== "none");
