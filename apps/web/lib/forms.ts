/** Estado que devuelven las acciones de formulario a la interfaz. */
export type FormState = {
  /** Clave de mensaje en Errors.* */
  error?: string;
  /** Clave de mensaje en Success.* */
  success?: string;
  /** Campos con error (se traducen en Errors.fields.*) */
  fields?: string[];
  /** Lo que escribió el usuario, para no vaciar el formulario si hay errores. */
  values?: Record<string, string>;
};

export const initialFormState: FormState = {};

const SECRET_FIELDS = new Set(["password", "confirm"]);

/** Convierte un FormData en objeto (ignora los campos internos de React). */
export function formToObject(formData: FormData): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string" && !key.startsWith("$")) result[key] = value;
  }
  return result;
}

/** Valores a devolver al formulario, sin contraseñas. */
export function keepValues(values: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(values).filter(([key]) => !SECRET_FIELDS.has(key)));
}
