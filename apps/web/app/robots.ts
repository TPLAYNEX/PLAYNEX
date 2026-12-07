import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const base = process.env.NEXT_PUBLIC_SITE_URL || "https://playnex.tplaynex.workers.dev";
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/*/account", "/*/admin", "/*/club/"] },
    sitemap: `${base}/sitemap.xml`,
  };
}
