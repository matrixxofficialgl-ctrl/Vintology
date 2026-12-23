import { appUrl } from "@/lib/app-url";
import type { MetadataRoute } from "next";

const APP_URL = appUrl();

export default function robots(): MetadataRoute.Robots {
  if (process.env.VT_ENV === "staging") {
    return { rules: [{ userAgent: "*", disallow: "/" }] };
  }
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // "/seller/" (with slash) blocks the private dashboard without also
        // blocking the public /seller-centre and /seller-guidelines pages,
        // which a bare "/seller" prefix would match.
        disallow: ["/account", "/seller/", "/admin", "/cart", "/checkout", "/messages", "/order", "/api", "/dev", "/sell/new"],
      },
    ],
    sitemap: `${APP_URL}/sitemap.xml`,
  };
}
