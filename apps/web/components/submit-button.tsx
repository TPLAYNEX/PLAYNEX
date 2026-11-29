"use client";

import { useFormStatus } from "react-dom";
import { buttonClass, cn } from "./ui";

export function SubmitButton({
  children,
  pendingText,
  variant = "primary",
  className,
}: {
  children: React.ReactNode;
  pendingText?: string;
  variant?: keyof typeof buttonClass;
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={cn(buttonClass[variant], className)}>
      {pending && pendingText ? pendingText : children}
    </button>
  );
}
