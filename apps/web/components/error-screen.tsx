"use client";

import { useEffect } from "react";

const CHUNK = /Loading chunk|ChunkLoadError|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i;

/**
 * Pantalla de error clara (nunca en negro). Si el fallo es porque la página abierta es de una
 * versión anterior de la web, recarga sola una vez. Además avisa del error al servidor.
 */
export function ErrorScreen({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    try {
      void fetch("/api/client-error", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: error.message, digest: error.digest, stack: error.stack, url: location.href, ua: navigator.userAgent }),
        keepalive: true,
      });
    } catch {
      // sin conexión: nada que hacer
    }
    if (CHUNK.test(`${error.name} ${error.message}`)) {
      try {
        if (!sessionStorage.getItem("playnex-reloaded")) {
          sessionStorage.setItem("playnex-reloaded", "1");
          location.reload();
        }
      } catch {
        location.reload();
      }
    }
  }, [error]);

  return (
    <div style={{ minHeight: "100vh", background: "#1b2126", color: "#f2f5f4", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, fontFamily: "system-ui, sans-serif" }}>
      <div style={{ maxWidth: 420, textAlign: "center" }}>
        <p style={{ fontSize: 28, fontWeight: 900, color: "#3ef0b0" }}>PuntoLab</p>
        <p style={{ marginTop: 12, fontSize: 18, fontWeight: 700 }}>Algo ha fallado al abrir esta página.</p>
        <p style={{ marginTop: 8, fontSize: 14, color: "#a7b3ae" }}>Pulsa «Recargar». Si vuelve a pasar, el equipo ya ha recibido el aviso del error.</p>
        <div style={{ marginTop: 20, display: "flex", gap: 8, justifyContent: "center" }}>
          <button type="button" onClick={() => location.reload()} style={{ background: "#3ef0b0", color: "#062a1e", border: 0, borderRadius: 12, padding: "10px 18px", fontWeight: 700 }}>
            Recargar
          </button>
          <button type="button" onClick={() => reset()} style={{ background: "#1b2023", color: "#f2f5f4", border: "1px solid #3ef0b0", borderRadius: 12, padding: "10px 18px", fontWeight: 700 }}>
            Reintentar
          </button>
        </div>
        {error.digest ? <p style={{ marginTop: 16, fontSize: 11, color: "#a7b3ae" }}>Código: {error.digest}</p> : null}
      </div>
    </div>
  );
}
