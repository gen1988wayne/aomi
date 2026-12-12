import { initBotId } from "botid/client/core";
import { BOT_PROTECT } from "@/modules/security/bot-routes";

// Invisible robot test: adds a proof to form posts on the pages in BOT_CHECKED_PAGES.
initBotId({ protect: [...BOT_PROTECT] });
