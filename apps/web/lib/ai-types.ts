/** Fuente de una respuesta de la IA, para que el usuario sepa de dónde sale cada cosa. */
export type AiSource = {
  kind: "playnex" | "own" | "approved_external" | "web" | "user_memory";
  ref: string;
  title: string;
  url: string | null;
};
