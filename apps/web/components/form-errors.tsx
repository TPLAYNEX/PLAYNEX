"use client";

import { useTranslations } from "next-intl";
import type { FormState } from "@/lib/forms";
import { Alert } from "./ui";

/** Mensaje general de error o de éxito de un formulario. */
export function FormMessage({ state }: { state: FormState }) {
  const tErrors = useTranslations("Errors");
  const tSuccess = useTranslations("Success");
  if (state.error) return <Alert tone="error">{tErrors(state.error as never)}</Alert>;
  if (state.success) return <Alert tone="success">{tSuccess(state.success as never)}</Alert>;
  return null;
}

/** Devuelve el mensaje de error traducido de un campo, si lo tiene. */
export function useFieldError(state: FormState) {
  const t = useTranslations("Errors.fields");
  return (field: string) => (state.fields?.includes(field) ? t(field as never) : undefined);
}
