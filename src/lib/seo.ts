import type { Metadata } from "next";
import {
  DEFAULT_DESCRIPTION,
  DEFAULT_OG_IMAGE,
  SITE_NAME,
  SITE_TAGLINE,
  SITE_URL,
} from "@/constants/seo";
import type { Restaurant } from "@/lib/types";

export function canonicalUrl(pathname: string): string {
  const clean = pathname.startsWith("/") ? pathname : `/${pathname}`;
  const normalized = clean === "/" ? "/" : clean.replace(/\/+$/, "");
  return `${SITE_URL}${normalized === "/" ? "" : normalized}`;
}

export interface BuildMetadataInput {
  title?: string;
  description?: string;
  path?: string;
  noindex?: boolean;
}

export function buildMetadata(input: BuildMetadataInput = {}): Metadata {
  const fullTitle = input.title
    ? `${input.title} | ${SITE_NAME}`
    : `${SITE_NAME}: ${SITE_TAGLINE}`;
  const description = input.description || DEFAULT_DESCRIPTION;
  const canonical = canonicalUrl(input.path || "/");

  return {
    metadataBase: new URL(SITE_URL),
    title: fullTitle,
    description,
    alternates: {
      canonical,
      types: {
        "application/rss+xml": canonicalUrl("/feed.xml"),
      },
    },
    robots: input.noindex
      ? { index: false, follow: false }
      : { index: true, follow: true },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      title: fullTitle,
      description,
      url: canonical,
      images: [
        {
          url: DEFAULT_OG_IMAGE,
          width: 1200,
          height: 630,
          alt: `${SITE_NAME}: ${SITE_TAGLINE}`,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: fullTitle,
      description,
      images: [DEFAULT_OG_IMAGE],
    },
  };
}

export function websiteJsonLd() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${SITE_URL}/#organization`,
        name: SITE_NAME,
        url: SITE_URL,
        description: DEFAULT_DESCRIPTION,
      },
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        url: SITE_URL,
        name: `${SITE_NAME}: ${SITE_TAGLINE}`,
        publisher: { "@id": `${SITE_URL}/#organization` },
      },
      {
        "@type": "SoftwareApplication",
        "@id": `${SITE_URL}/#app`,
        name: SITE_NAME,
        applicationCategory: "FoodDeliveryApplication",
        operatingSystem: "Web",
        url: SITE_URL,
        offers: {
          "@type": "Offer",
          price: "0",
          priceCurrency: "USD",
        },
      },
    ],
  };
}

export function restaurantJsonLd(restaurant: Restaurant) {
  const url = canonicalUrl(`/restaurants/${restaurant.slug}`);
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Restaurant",
        "@id": `${url}#restaurant`,
        name: restaurant.name,
        description: `Sample kitchen in a demonstration. ${restaurant.description}`,
        servesCuisine: restaurant.cuisine,
        url,
        address: {
          "@type": "PostalAddress",
          addressLocality: restaurant.district,
          addressRegion: "NY",
          addressCountry: "US",
        },
      },
      breadcrumbListJsonLd([
        { name: "Home", path: "/" },
        { name: "Menu", path: "/explore" },
        { name: restaurant.name, path: `/restaurants/${restaurant.slug}` },
      ]),
    ],
  };
}

export function serializeJsonLd(payload: unknown): string {
  return JSON.stringify(payload).replace(/</g, "\\u003c");
}

export function breadcrumbListJsonLd(
  items: Array<{ name: string; path: string }>
) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: canonicalUrl(item.path),
    })),
  };
}
