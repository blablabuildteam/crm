import type { NextConfig } from "next";

// cacheComponents staat bewust uit: bijna elke pagina in dit CRM leest live data.
const nextConfig: NextConfig = {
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
