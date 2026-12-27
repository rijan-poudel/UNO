// The public origin every absolute URL (canonical, sitemap, previews) is built from.
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ??
  process.env.VERCEL_PROJECT_PRODUCTION_URL ??
  "http://localhost:3004"
).replace(/\/$/, "");

export const SITE_TAGLINE = "Your table. Your rules.";
export const SITE_DESCRIPTION =
  "Play UNO free with friends or bots. Classic, No Mercy and All Wild, private rooms for six, house rules, and smart bots. No ads, no sign-up.";
