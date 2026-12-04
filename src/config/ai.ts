/**
 * AOMI AI (the owner help chat). Draft limits — change freely.
 * The API key lives only in the server environment (ANTHROPIC_API_KEY).
 */
export const AI_MODEL = "claude-haiku-5-5";
/** Questions per business per day (the business's local day). */
export const AI_DAILY_LIMIT = 50;
/** The shared demo café gets more, since many visitors try it. */
export const AI_DAILY_LIMIT_DEMO = 150;
/** How many earlier messages are sent along with a new question. */
export const AI_HISTORY = 10;
/** Longest question accepted (characters). */
export const AI_MAX_QUESTION = 600;
