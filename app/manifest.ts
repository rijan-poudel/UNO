// Installable web app: add to home screen and play full-screen.
import type { MetadataRoute } from "next";
import { SITE_DESCRIPTION, SITE_TAGLINE } from "./site";

// Emitted at build time so the Capacitor static export can include it too.
export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `UNO — ${SITE_TAGLINE}`,
    short_name: "UNO",
    description: SITE_DESCRIPTION,
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#154ab8",
    theme_color: "#154ab8",
    categories: ["games", "entertainment"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/icons/maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
