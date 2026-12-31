import type { NextConfig } from "next";

// cacheComponents staat bewust uit: bijna elke pagina in dit CRM leest live data.
const nextConfig: NextConfig = {
  // Noindex op elke response, ook API's en bestanden die geen <meta>-tag hebben.
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
        // Niet in een iframe te laden (geen clickjacking op één-klik-knoppen zoals "inschrijven" of "scan starten").
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
        // Links naar LinkedIn, rapporten enz. lekken geen CRM-adressen (met bedrijfs-id's) naar andere sites.
        { key: "Referrer-Policy", value: "same-origin" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
      ],
    }];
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
