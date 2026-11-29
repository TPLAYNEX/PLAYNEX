import type { MetadataRoute } from "next";

// Manifest de la PWA: permite instalar PLAYNEX en la pantalla de inicio.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "PLAYNEX",
    short_name: "PLAYNEX",
    description: "Reserva, juega y compite.",
    start_url: "/",
    display: "standalone",
    background_color: "#f7f8f5",
    theme_color: "#0b1220",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
