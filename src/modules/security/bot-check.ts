import "server-only";
import { checkBotId } from "botid/server";

/**
 * Invisible robot test (Vercel BotID) for sign-up, login and public forms.
 * Only runs on Vercel (it needs Vercel's request context); locally and in tests it
 * always says "human". Fails open: if the check itself breaks, people can still
 * sign up and the rate limits still apply.
 * The page must be listed in BOT_CHECKED_PAGES (bot-routes.ts).
 */
export async function isLikelyBot(): Promise<boolean> {
  if (process.env.VERCEL !== "1") return false;
  try {
    const { isBot } = await checkBotId();
    return isBot;
  } catch (e) {
    console.error("botid check failed", e instanceof Error ? e.message : e);
    return false;
  }
}
