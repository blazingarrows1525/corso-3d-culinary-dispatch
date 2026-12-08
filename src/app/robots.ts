import type { MetadataRoute } from "next";
import { canonicalUrl } from "@/lib/seo";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/explore", "/restaurants/", "/ml-gates", "/security"],
        disallow: ["/api/", "/auth", "/agent-console", "/checkout"],
      },
    ],
    sitemap: canonicalUrl("/sitemap.xml"),
  };
}
