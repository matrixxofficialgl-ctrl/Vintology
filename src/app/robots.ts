import type { MetadataRoute } from "next";

const APP_URL = process.env.APP_URL ?? "http://localhost:3000";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/account", "/seller", "/admin", "/cart", "/checkout", "/messages", "/order", "/api", "/dev", "/sell/new"] }],
    sitemap: `${APP_URL}/sitemap.xml`,
  };
}
