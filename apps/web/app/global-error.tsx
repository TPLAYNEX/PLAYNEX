"use client";

import { ErrorScreen } from "@/components/error-screen";

// Si falla hasta la estructura de la página, se muestra igualmente una pantalla clara.
export default function GlobalError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="es">
      <body style={{ margin: 0 }}>
        <ErrorScreen {...props} />
      </body>
    </html>
  );
}
