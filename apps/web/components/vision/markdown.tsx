"use client";

import { Fragment, type ReactNode } from "react";

/**
 * Formato enriquecido para las respuestas de la IA (Markdown sencillo, sin HTML incrustado):
 * títulos, listas, listas numeradas, tablas, citas, código, negritas, cursivas y enlaces.
 * En el chat de un análisis, las etiquetas de tiempo que EXISTEN (p. ej. «-0,20 s», «IMPACTO»)
 * se convierten en botones que llevan a ese instante del vídeo; las demás se quedan como texto.
 */
export function Markdown({ text, times, onTime }: { text: string; times?: string[]; onTime?: (label: string) => void }) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const out: ReactNode[] = [];
  let i = 0;
  let key = 0;
  const inl = (s: string) => <Inline text={s} times={times} onTime={onTime} />;
  while (i < lines.length) {
    const line = lines[i]!;
    if (/^```/.test(line)) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i]!)) body.push(lines[i++]!);
      i++;
      out.push(
        <pre key={key++} className="overflow-x-auto rounded-xl bg-ink/90 p-3 text-xs text-white">
          <code>{body.join("\n")}</code>
        </pre>,
      );
      continue;
    }
    const h = /^(#{1,6})\s+(.*?)\s*#*$/.exec(line);
    if (h) {
      const lvl = h[1]!.length;
      out.push(
        <p key={key++} className={lvl <= 2 ? "mt-2 text-base font-black text-petrol" : "mt-1 font-bold"}>
          {inl(h[2]!)}
        </p>,
      );
      i++;
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1]!)) {
      const row = (l: string) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const head = row(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]!)) rows.push(row(lines[i++]!));
      out.push(
        <div key={key++} className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr>
                {head.map((c, k) => (
                  <th key={k} className="border-b border-ink/20 px-2 py-1 font-bold">
                    {inl(c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, n) => (
                <tr key={n} className="border-b border-ink/10">
                  {r.map((c, k) => (
                    <td key={k} className="px-2 py-1 align-top">
                      {inl(c)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*•]|\d+[.)])\s+/.test(lines[i]!)) items.push(lines[i++]!.replace(/^\s*([-*•]|\d+[.)])\s+/, ""));
      const List = ordered ? "ol" : "ul";
      out.push(
        <List key={key++} className={`${ordered ? "list-decimal" : "list-disc"} space-y-1 pl-5`}>
          {items.map((it, k) => (
            <li key={k}>{inl(it)}</li>
          ))}
        </List>,
      );
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      const q: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i]!)) q.push(lines[i++]!.replace(/^\s*>\s?/, ""));
      out.push(
        <blockquote key={key++} className="border-l-4 border-brand pl-3 text-muted">
          {inl(q.join(" "))}
        </blockquote>,
      );
      continue;
    }
    if (/^\s*-{3,}\s*$/.test(line) || !line.trim()) {
      i++;
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !/^(#{1,6}\s|```|\s*([-*•]|\d+[.)])\s+|\s*>|\s*\|)/.test(lines[i]!)) para.push(lines[i++]!);
    if (!para.length) para.push(lines[i++]!);
    out.push(<p key={key++}>{inl(para.join(" "))}</p>);
  }
  return <div className="space-y-2 break-words">{out}</div>;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function Inline({ text, times, onTime }: { text: string; times?: string[]; onTime?: (label: string) => void }) {
  const timeAlt = times?.length && onTime ? times.map(esc).join("|") : null;
  const re = new RegExp(`(\\*\\*[^*]+\\*\\*|\\*[^*\\s][^*]*\\*|\`[^\`]+\`|\\[[^\\]]+\\]\\(https?:\\/\\/[^\\s)]+\\)${timeAlt ? `|${timeAlt}` : ""})`, "g");
  const parts = text.split(re);
  return (
    <>
      {parts.map((p, k) => {
        if (!p) return null;
        if (/^\*\*[^*]+\*\*$/.test(p)) return <strong key={k}>{p.slice(2, -2)}</strong>;
        if (/^\*[^*]+\*$/.test(p)) return <em key={k}>{p.slice(1, -1)}</em>;
        if (/^`[^`]+`$/.test(p))
          return (
            <code key={k} className="rounded bg-ink/10 px-1">
              {p.slice(1, -1)}
            </code>
          );
        const link = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(p);
        if (link)
          return (
            <a key={k} href={link[2]} target="_blank" rel="noopener noreferrer" className="font-semibold text-petrol underline">
              {link[1]}
            </a>
          );
        if (timeAlt && times!.includes(p))
          return (
            <button key={k} type="button" onClick={() => onTime!(p)} className="mx-0.5 inline-flex items-center gap-1 rounded-full bg-brand/20 px-2 py-0.5 text-xs font-bold text-petrol hover:bg-brand/40" title={p}>
              ▶ {p}
            </button>
          );
        return <Fragment key={k}>{p}</Fragment>;
      })}
    </>
  );
}
