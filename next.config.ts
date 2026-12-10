import type { NextConfig } from "next";

// cacheComponents staat bewust uit: bijna elke pagina in dit CRM leest live data.
const nextConfig: NextConfig = {
  // Noindex op elke response, ook API's en bestanden die geen <meta>-tag hebben.
  async headers() {
    return [{ source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" }] }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
