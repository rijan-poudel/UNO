import type { MetadataRoute } from "next";
import { SITE_URL } from "./site";

// Emitted at build time so the Capacitor static export can include it too.
export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: SITE_URL, changeFrequency: "weekly", priority: 1 }];
}
