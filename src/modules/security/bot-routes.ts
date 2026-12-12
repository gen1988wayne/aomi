/**
 * Pages whose forms are checked for robots (Vercel BotID, invisible to people).
 * The browser script adds its proof to POSTs from these pages (server actions post
 * to the page they are on); the matching server actions call `isLikelyBot()`.
 * Add a page here AND call `isLikelyBot()` in its action, or real people get blocked.
 */
export const BOT_CHECKED_PAGES = [
  "/login",
  "/signup",
  "/forgot-password",
  "/crew/login",
  "/onboarding",
  "/demo",
  "/member/*",
  "/p/*",
  "/f/*",
] as const;

export const BOT_PROTECT = BOT_CHECKED_PAGES.map((path) => ({ path, method: "POST" as const }));
