import type { MetadataRoute } from "next";

/** Intern CRM: geen enkele crawler welkom. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", disallow: "/" } };
}
