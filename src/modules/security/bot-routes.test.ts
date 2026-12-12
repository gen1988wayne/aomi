import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BOT_CHECKED_PAGES, BOT_PROTECT } from "./bot-routes";

// Each robot-checked action, and the pages whose forms call it. If an action checks
// for robots but its page isn't listed, the browser never sends the proof and every
// real person would be blocked.
const CHECKED: Record<string, { fn: string[]; pages: string[] }> = {
  "src/app/(auth)/actions.ts": { fn: ["signIn", "signUp", "requestPasswordReset", "resendConfirmation"], pages: ["/login", "/signup", "/forgot-password"] },
  "src/app/crew/login/actions.ts": { fn: ["crewLogin"], pages: ["/crew/login"] },
  "src/app/member/[outletId]/actions.ts": { fn: ["joinMember", "loginMember"], pages: ["/member/*"] },
  "src/app/demo/actions.ts": { fn: ["startDemo"], pages: ["/demo"] },
  "src/app/onboarding/actions.ts": { fn: ["createBusiness"], pages: ["/onboarding"] },
  "src/app/p/[outletId]/actions.ts": { fn: ["placePickup"], pages: ["/p/*"] },
  "src/app/f/[outletId]/actions.ts": { fn: ["submitFeedback"], pages: ["/f/*"] },
};

function body(src: string, fn: string) {
  const start = src.indexOf(`export async function ${fn}(`);
  expect(start, fn).toBeGreaterThanOrEqual(0);
  const next = src.indexOf("\nexport ", start + 1);
  return src.slice(start, next < 0 ? undefined : next);
}

describe("robot check (BotID)", () => {
  it("only protects POSTs, on the listed pages", () => {
    expect(BOT_PROTECT.every((r) => r.method === "POST")).toBe(true);
    expect(BOT_PROTECT.map((r) => r.path)).toEqual([...BOT_CHECKED_PAGES]);
  });

  it("every checked action's pages are listed, and the action really checks", () => {
    for (const [file, { fn, pages }] of Object.entries(CHECKED)) {
      const src = readFileSync(file, "utf8");
      for (const f of fn) expect(body(src, f), `${file} ${f}`).toContain("await isLikelyBot()");
      for (const p of pages) expect(BOT_CHECKED_PAGES as readonly string[], p).toContain(p);
    }
  });

  it("no other action uses the robot check without being listed here", () => {
    const listed = Object.keys(CHECKED);
    const users = execSync("grep -rl 'isLikelyBot()' src/app || true", { encoding: "utf8" }).trim().split("\n").filter(Boolean);
    for (const u of users) expect(listed, u).toContain(u);
  });
});
