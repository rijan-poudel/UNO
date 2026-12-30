import type { MetadataRoute } from "next";
import { SITE_URL } from "./site";

// Emitted at build time so the Capacitor static export can include it too.
export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
