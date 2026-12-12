/**
 * Every server action can be called by anyone on the internet who knows its
 * id, not just from our own buttons. This test makes sure each one starts
 * with a check: staff actions with an outlet/role guard, public ones with
 * their own token, member or rate-limit check. A new action without one
 * fails here until it gets a guard (or is added below with a reason).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "..");

/** Calls that count as "checked who is asking" when they come first in an action. */
const GUARDS = [
  /\bguard\(outletId/, // staff: getOutletContext + can(role, permission)
  /\bownerGuard\(outletId/, // staff management: owners only
  /\bgetOutletContext\(outletId\)[\s\S]{0,80}\bcan\(/, // same, written out
  /\bloadPublicTable\(token\)/, // QR table page: secret table token
  /\bmoveTicketForScreen\(token/, // kitchen screen: secret screen token
  /\bTOKEN\.safeParse\(token\)/, // phone scanner: secret phone token, checked again in the database
  /\boutletFor\(outletId\)/, // member page: outlet with members on; actions then need the signed member cookie
  /\bpickupContext\(outletId\)/, // pickup page: same, plus pickup switched on
  /\ballowRate(ForIp)?\(/, // sign-in, sign-up, demo: rate limited, Supabase Auth checks the password
  /\bgetOutletContext\(outletId\)/, // signed in with access to this outlet (low-risk actions on the person's own data; RLS checks again)
  /\badminFor\("\w+"\)/, // AOMI crew console: crew member with this permission, two-step login done
  /\bgetAdmin\(\)[\s\S]{0,40}if \(!admin\)/, // crew member (changing their own password)
  /\bownerOnly\(outletId\)/, // billing: the outlet's owner
  /\bloadKiosk\(token\)/, // kiosk tablet: secret kiosk token
  /\bloadFeedbackOutlet\(outletId\)[\s\S]{0,200}allowRateForIp/, // feedback page: feedback switched on + rate limited
  /\btranslateGuard\(outletId\)/, // AOMI AI menu translate: getOutletContext + can(role, "menu.edit")
  /\bgetCurrentUser\(\)[\s\S]{0,300}(readPortalSession|listMyBusinesses|if \(!user)/, // portal: business login (+ portal session / own businesses)
];

/** Actions that need no guard, and why. */
const OPEN: Record<string, string> = {
  "actions.ts#setLocale": "only sets the visitor's own language cookie",
  "actions.ts#signOut": "signs the visitor's own browser out",
  "member/[outletId]/actions.ts#logoutMember": "deletes the visitor's own member cookie",
  "app/o/[outletId]/menu/actions.ts#loadSampleMenu": "calls importItems, which has the menu.edit guard",
  "(auth)/actions.ts#switchAccount": "signs the visitor's own browser out",
  "(auth)/actions.ts#setNewPassword": "changes the password of the login the emailed reset link signed in (Supabase checks the link)",
  "crew/login/actions.ts#crewLogout": "signs the visitor's own browser out",
  "portal/unlock/actions.ts#lockPortal": "closes the visitor's own portal session",
  "f/[outletId]/actions.ts#markGoogleOpened": "only sets 'opened Google' on a feedback row found by its unguessable id",
}

function serverFiles(dir: string): string[] {
  // Directory entries carry their type, so there is no separate stat-then-read.
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) return serverFiles(p);
    return entry.isFile() && /\.tsx?$/.test(entry.name) && !entry.name.includes(".test.") && /^\s*["']use server["']/.test(readFileSync(p, "utf8")) ? [p] : [];
  });
}

function actions() {
  return serverFiles(join(ROOT, "app")).flatMap((file) => {
    const src = readFileSync(file, "utf8");
    const found = [...src.matchAll(/export\s+async\s+function\s+(\w+)\s*\(/g)];
    return found.map((m, i) => {
      const end = i + 1 < found.length ? found[i + 1].index : src.length;
      // The first part of the body: the guard must come before any real work.
      const head = src.slice(m.index, Math.min(end, m.index + 1400));
      return { id: `${relative(join(ROOT, "app"), file)}#${m[1]}`, head };
    });
  });
}

describe("server actions", () => {
  const all = actions();

  it("are found", () => {
    expect(all.length).toBeGreaterThan(50);
  });

  it.each(all.map((a) => [a.id, a.head]))("%s checks who is asking first", (id, head) => {
    if (OPEN[id]) return;
    expect(GUARDS.some((g) => g.test(head)), `${id} has no guard. Add one (see GUARDS), or list it in OPEN with a reason.`).toBe(true);
  });

  it("only export async functions (anything exported from a server file is callable)", () => {
    for (const file of serverFiles(join(ROOT, "app"))) {
      const src = readFileSync(file, "utf8");
      const other = [...src.matchAll(/^export\s+(?!async\s+function|type\s|interface\s)(\w+)/gm)].map((m) => m[1]);
      expect(other, relative(ROOT, file)).toEqual([]);
    }
  });

  it("keep the OPEN list current", () => {
    const ids = new Set(all.map((a) => a.id));
    for (const id of Object.keys(OPEN)) expect(ids.has(id), `${id} no longer exists`).toBe(true);
  });
});
