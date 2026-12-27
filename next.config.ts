import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    optimizePackageImports: ["lucide-react", "sonner"],
  },
  poweredByHeader: false,
  // Cached clients can still request the artwork's previous URL.
  redirects() {
    return [
      {
        source: "/artwork/cards/color-roulette.png",
        destination: "/artwork/cards/color-roulette.webp",
        permanent: true,
      },
    ];
  },
  async headers() {
    // Static media never changes under the same name; keep it off the network
    // for returning players while still allowing a weekly revalidation.
    const mediaCache = [
      {
        key: "Cache-Control",
        value:
          "public, max-age=604800, s-maxage=604800, stale-while-revalidate=86400",
      },
    ];
    return [
      { source: "/artwork/:path*", headers: mediaCache },
      { source: "/icons/:path*", headers: mediaCache },
      { source: "/audio/:path*", headers: mediaCache },
    ];
  },
  turbopack: {
    root: process.cwd(),
  },
};

export default nextConfig;
