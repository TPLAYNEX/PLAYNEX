import type { MetadataRoute } from "next";

// Manifest de la PWA: permite instalar PLAYNEX en la pantalla de inicio.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "PLAYNEX",
    short_name: "PLAYNEX",
    description: "Reserva, juega y compite.",
    start_url: "/",
    display: "standalone",
    background_color: "#f5faf9",
    theme_color: "#0d4c5a",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
