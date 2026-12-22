import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import localFont from "next/font/local";
import { AppShell } from "@/components/layout/AppShell";
import { SESSION_COOKIE_NAME } from "@/lib/auth";
import { buildMetadata, serializeJsonLd, websiteJsonLd } from "@/lib/seo";
import "./globals.css";
import "./experience.css";

// Archivo for Latin text, cut down to the weights and widths used here: 57 KB instead of 90.
const archivo = localFont({
  src: "./fonts/archivo.woff2",
  variable: "--font-archivo",
  weight: "400 750",
  declarations: [{ prop: "font-stretch", value: "100% 125%" }],
  display: "swap",
  // Not preloaded: on slow mobile links the preload competed with the hero photograph.
  // Text paints immediately in the metric-matched fallback and swaps when this arrives.
  preload: false,
});

export const metadata: Metadata = buildMetadata();

export const viewport: Viewport = {
  themeColor: "#eef1f2",
  colorScheme: "light",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const hdrs = await headers();
  const nonce = hdrs.get("x-nonce") ?? undefined;
  // Without this cookie nobody is signed in, so pages can say so at once instead of asking the server first.
  const maybeSignedIn = (await cookies()).has(SESSION_COOKIE_NAME);

  return (
    <html
      lang="en"
      className={`${archivo.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <script
          type="application/ld+json"
          nonce={nonce}
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(websiteJsonLd()) }}
        />
        <AppShell maybeSignedIn={maybeSignedIn}>{children}</AppShell>
      </body>
    </html>
  );
}
