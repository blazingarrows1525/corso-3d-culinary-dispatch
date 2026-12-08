export const SITE_NAME = "CORSO";
export const SITE_TAGLINE = "3D Culinary Dispatch & Verified Food Delivery";

const rawOrigin =
  process.env.NEXT_PUBLIC_SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : "https://corso-3d-culinary-dispatch.vercel.app");

export const SITE_URL = rawOrigin.replace(/\/+$/, "");

export const DEFAULT_DESCRIPTION =
  "End-to-end secure food delivery platform featuring live 3D urban dispatch, X-Ray dish inspection, SHA-256 thermal chain-of-custody proofs, scikit-learn ML quality gates, and AI + Human concierge support.";

export const DEFAULT_OG_IMAGE = "/opengraph-image";
export const TWITTER_HANDLE = "@corsodispatch";

export const SITE_KEYWORDS = [
  "3D food delivery",
  "WebGL dish inspector",
  "thermal chain of custody",
  "ML delivery prediction",
  "scikit-learn dispatch gates",
  "SHA-256 proof of delivery",
  "AI human concierge food delivery",
];
