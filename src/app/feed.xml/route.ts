import { DEFAULT_DESCRIPTION, SITE_NAME, SITE_URL } from "@/constants/seo";
import { listRestaurants } from "@/lib/queries";
import { canonicalUrl } from "@/lib/seo";

export const dynamic = "force-dynamic";

function escapeXml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export async function GET() {
  const restaurants = await listRestaurants();
  const now = new Date().toUTCString();

  const itemsXml = restaurants
    .map(
      (r) => `
    <item>
      <title>${escapeXml(`${r.name} — ${r.cuisine}`)}</title>
      <link>${escapeXml(canonicalUrl(`/restaurants/${r.slug}`))}</link>
      <guid isPermaLink="true">${escapeXml(canonicalUrl(`/restaurants/${r.slug}`))}</guid>
      <pubDate>${now}</pubDate>
      <description>${escapeXml(`${r.tagline}. ${r.description}`)}</description>
    </item>`
    )
    .join("");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(`${SITE_NAME} 3D Culinary Dispatch`)}</title>
    <link>${escapeXml(SITE_URL)}</link>
    <description>${escapeXml(DEFAULT_DESCRIPTION)}</description>
    <language>en-us</language>
    <lastBuildDate>${now}</lastBuildDate>
    <atom:link href="${escapeXml(canonicalUrl("/feed.xml"))}" rel="self" type="application/rss+xml" />${itemsXml}
  </channel>
</rss>`;

  return new Response(xml, {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=600, s-maxage=600",
    },
  });
}
