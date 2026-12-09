import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Space_Grotesk } from "next/font/google";
import { AppShell } from "@/components/layout/AppShell";
import { buildMetadata, serializeJsonLd, websiteJsonLd } from "@/lib/seo";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin"],
  weight: ["400", "600"],
  display: "swap",
  // Not preloaded: on slow mobile links the preload competed with the render-blocking
  // CSS. Text paints immediately in the fallback face and swaps when this arrives.
  preload: false,
});

export const metadata: Metadata = buildMetadata();

export const viewport: Viewport = {
  themeColor: "#08090c",
  colorScheme: "dark",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const hdrs = await headers();
  const nonce = hdrs.get("x-nonce") ?? undefined;

  return (
    <html
      lang="en"
      className={`${spaceGrotesk.variable} h-full antialiased dark`}
    >
      <body className="min-h-full flex flex-col bg-[#08090c] text-[#f5f1e8]">
        <script
          type="application/ld+json"
          nonce={nonce}
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(websiteJsonLd()) }}
        />
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
