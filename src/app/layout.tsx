import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import { Archivo } from "next/font/google";
import { AppShell } from "@/components/layout/AppShell";
import { SESSION_COOKIE_NAME } from "@/lib/auth";
import { buildMetadata, serializeJsonLd, websiteJsonLd } from "@/lib/seo";
import "./globals.css";
import "./experience.css";

const archivo = Archivo({
  variable: "--font-archivo",
  subsets: ["latin"],
  axes: ["wdth"],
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
