export const SITE_NAME = "CORSO";
export const SITE_TAGLINE = "Hot food that can prove it stayed hot";

const rawOrigin =
  process.env.NEXT_PUBLIC_SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : "https://corso-3d-culinary-dispatch.vercel.app");

export const SITE_URL = rawOrigin.replace(/\/+$/, "");

export const DEFAULT_DESCRIPTION =
  "A food delivery demonstration with a live temperature on every order. Follow the ride across a 3D map of Lower Manhattan, see how hot your dinner will arrive, and check the signed record at the door.";

export const DEFAULT_OG_IMAGE = "/og.jpg";
