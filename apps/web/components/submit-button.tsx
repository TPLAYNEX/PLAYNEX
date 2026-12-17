"use client";

import { useFormStatus } from "react-dom";
import { buttonClass, cn } from "./ui";

export function SubmitButton({
  children,
  pendingText,
  variant = "primary",
  className,
  name,
  value,
  disabled = false,
}: {
  children: React.ReactNode;
  pendingText?: string;
  variant?: keyof typeof buttonClass;
  className?: string;
  /** Para formularios con varios botones (p. ej. «Resolver» / «Descartar»). */
  name?: string;
  value?: string;
  /** Desactivado por el formulario (p. ej. texto demasiado largo). */
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" name={name} value={value} disabled={pending || disabled} className={cn(buttonClass[variant], className)}>
      {pending && pendingText ? pendingText : children}
    </button>
  );
}
