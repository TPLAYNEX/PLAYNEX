import type { MetadataRoute } from "next";

// Manifest de la PWA: permite instalar PuntoLab en la pantalla de inicio.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "PuntoLab",
    short_name: "PuntoLab",
    description: "Reserva, juega y compite.",
    start_url: "/",
    id: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    categories: ["sports", "lifestyle"],
    background_color: "#1b2126",
    theme_color: "#1b2126",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    // Accesos directos al mantener pulsado el icono de la app
    shortcuts: [
      { name: "Reservar pista", short_name: "Reservar", url: "/es/clubs" },
      { name: "Partidos", short_name: "Partidos", url: "/es/matches" },
      { name: "Torneos", short_name: "Torneos", url: "/es/tournaments" },
    ],
  };
}
