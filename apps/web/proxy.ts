import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

// En Next.js 16, el antiguo middleware.ts se llama proxy.ts.
// Redirige a /es o /en según el idioma del navegador.
// En la fase 2 se añadirá aquí la renovación de la sesión de Supabase.
export default createMiddleware(routing);

export const config = {
  matcher: "/((?!api|_next|_vercel|.*\\..*).*)",
};
