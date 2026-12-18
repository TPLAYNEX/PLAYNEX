import type { ComponentProps, ReactNode } from "react";

/** Componentes base del sistema de diseño de GNOHUB. */

export function cn(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

export function Card({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("rounded-2xl border border-brand/25 bg-surface/90 p-6 shadow-[0_12px_34px_-14px_rgb(0_0_0/0.55),inset_0_1px_0_rgb(255_255_255/0.05)] backdrop-blur-sm", className)} {...props} />;
}

export function Label({ className, ...props }: ComponentProps<"label">) {
  return <label className={cn("text-sm font-semibold", className)} {...props} />;
}

const fieldClass =
  "mt-1 block w-full rounded-xl border border-ink/15 bg-paper px-3 py-2.5 text-base outline-none transition focus:border-ink focus:ring-2 focus:ring-brand aria-[invalid=true]:border-red-500";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(fieldClass, className)} {...props} />;
}

export function Select({ className, ...props }: ComponentProps<"select">) {
  return <select className={cn(fieldClass, className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cn(fieldClass, className)} {...props} />;
}

export function Field({
  label,
  htmlFor,
  error,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && !error ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
      {error ? (
        <p className="mt-1 text-sm text-red-600" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function Alert({ tone = "info", children }: { tone?: "info" | "error" | "success"; children: ReactNode }) {
  const tones = {
    info: "border-ink/10 bg-surface",
    error: "border-red-200 bg-red-50 text-red-800",
    success: "border-brand/40 bg-mist text-petrol",
  };
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cn("rounded-xl border p-4 text-sm", tones[tone])}>
      {children}
    </div>
  );
}

export function Badge({ tone = "neutral", children }: { tone?: "neutral" | "warning" | "success" | "danger"; children: ReactNode }) {
  const tones = {
    neutral: "bg-ink/5 text-ink",
    warning: "bg-amber-100 text-amber-900",
    success: "bg-brand/20 text-petrol",
    danger: "bg-red-100 text-red-800",
  };
  return <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-bold", tones[tone])}>{children}</span>;
}

export const buttonClass = {
  primary:
    "inline-flex min-h-11 items-center justify-center rounded-xl sm:min-h-0 bg-gradient-to-r from-brand to-[#2ad4e0] px-4 py-2.5 text-sm font-bold text-brand-ink shadow-[0_6px_22px_-8px_rgb(62_240_176/0.6)] transition hover:brightness-110 disabled:opacity-50",
  secondary:
    "inline-flex min-h-11 items-center justify-center rounded-xl sm:min-h-0 border border-brand/30 bg-surface/80 px-4 py-2.5 text-sm font-bold backdrop-blur transition hover:border-brand hover:text-petrol disabled:opacity-50",
  brand:
    "inline-flex min-h-11 items-center justify-center rounded-xl sm:min-h-0 bg-gradient-to-r from-brand to-[#2ad4e0] px-4 py-2.5 text-sm font-bold text-brand-ink shadow-[0_8px_26px_-6px_rgb(62_240_176/0.6)] transition hover:brightness-110",
};

export function PageShell({ title, subtitle, children, wide }: { title: string; subtitle?: string; children: ReactNode; wide?: boolean }) {
  return (
    <main className={cn("mx-auto w-full px-6 py-10", wide ? "max-w-5xl" : "max-w-lg")}>
      <h1 className="text-3xl font-extrabold tracking-tight">{title}</h1>
      {subtitle ? <p className="mt-2 text-muted">{subtitle}</p> : null}
      <div className="mt-8">{children}</div>
    </main>
  );
}
