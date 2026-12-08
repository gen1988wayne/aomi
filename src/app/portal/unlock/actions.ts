"use server";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/safe-next";
import { endPortalSession, startPortalSession } from "@/modules/accounts/portal";
import { LOCK_MINUTES, MAX_WRONG, pinMatches } from "@/modules/cafe/pin";
import { allowRate } from "@/modules/security/rate-limit";
import { getCurrentUser, listMyBusinesses } from "@/modules/tenancy/data";

export type UnlockState = { error?: string; code?: string; left?: number };

const portalNext = (v: FormDataEntryValue | null) => {
  const n = safeNextPath(v, "/portal");
  return n.startsWith("/portal") && !n.startsWith("/portal/unlock") ? n : "/portal";
};

/**
 * Open the Backend Portal with a personal ID + PIN. Only owners and managers
 * of the businesses this browser's business login belongs to. 5 wrong PINs
 * per person per 10 minutes.
 */
export async function unlockPortal(_prev: UnlockState, fd: FormData): Promise<UnlockState> {
  const user = await getCurrentUser();
  const admin = createAdminClient();
  if (!user || !admin) return { error: "login" };
  const code = String(fd.get("code") ?? "").trim().toLowerCase();
  const pin = String(fd.get("pin") ?? "");
  if (!code || !/^[0-9]{4,6}$/.test(pin)) return { error: "wrong", code };
  // Counted atomically before the PIN is checked, so many tries sent at once can't get past the lockout below.
  if (!(await allowRate("portalPinLogin", user.id))) return { error: "locked", code };
  const mine = await listMyBusinesses(user.id);
  const myRole = new Map(mine.map((b) => [b.id, b.role]));
  const { data: rows } = await admin
    .from("business_members")
    .select("business_id, user_id, role, pin_salt, pin_hash")
    .eq("staff_code", code)
    .in("business_id", mine.length ? mine.map((b) => b.id) : ["00000000-0000-0000-0000-000000000000"]);
  // A login that isn't the owner's (e.g. a manager's own email) may only open the portal as themselves.
  const m = (rows ?? []).find((r) => myRole.get(r.business_id) === "owner" || r.user_id === user.id);
  if (!m) return { error: "wrong", code };
  const since = new Date(Date.now() - LOCK_MINUTES * 60_000).toISOString();
  const { count } = await admin.from("pin_attempts").select("id", { count: "exact", head: true }).eq("business_id", m.business_id).eq("user_id", m.user_id).eq("ok", false).gte("at", since);
  if ((count ?? 0) >= MAX_WRONG) return { error: "locked", code };
  if (!(await allowRate("portalPinPerson", `${m.business_id}:${m.user_id}`))) return { error: "locked", code };
  const good = pinMatches(m.pin_salt, m.pin_hash, pin);
  await admin.from("pin_attempts").insert({ business_id: m.business_id, user_id: m.user_id, ok: good });
  if (!good) {
    const left = MAX_WRONG - (count ?? 0) - 1;
    return left > 0 ? { error: "wrong", code, left } : { error: "locked", code };
  }
  if (m.role !== "owner" && m.role !== "manager") return { error: "noAccess", code };
  const { data: p } = await admin.from("profiles").select("display_name").eq("id", m.user_id).maybeSingle();
  await startPortalSession(user.id, { businessId: m.business_id, memberId: m.user_id, role: m.role, name: p?.display_name?.trim() || code });
  redirect(portalNext(fd.get("next")));
}

/** First visit: the owner (on the business login) creates their Owner ID and PIN. */
export async function createOwnerLogin(_prev: UnlockState, fd: FormData): Promise<UnlockState> {
  const user = await getCurrentUser();
  const supabase = await createClient();
  if (!user || !supabase) return { error: "login" };
  const businessId = String(fd.get("businessId") ?? "");
  const code = String(fd.get("code") ?? "").trim().toLowerCase();
  const pin = String(fd.get("pin") ?? "");
  const name = String(fd.get("name") ?? "").trim().slice(0, 60);
  if (pin !== String(fd.get("pin2") ?? "")) return { error: "mismatch", code };
  const owned = (await listMyBusinesses(user.id)).find((b) => b.id === businessId && b.role === "owner");
  if (!owned) return { error: "login", code };
  const { error } = await supabase.rpc("set_staff_login", { p_business: businessId, p_user: user.id, p_code: code, p_pin: pin });
  if (error) return { error: ["codeFormat", "codeTaken", "pinFormat", "pinTaken"].includes(error.hint ?? "") ? error.hint! : "failed", code };
  if (name) await supabase.from("profiles").update({ display_name: name }).eq("id", user.id);
  await startPortalSession(user.id, { businessId, memberId: user.id, role: "owner", name: name || code });
  redirect(portalNext(fd.get("next")));
}

/** "Lock": close the portal on this device (the café login stays). */
export async function lockPortal() {
  await endPortalSession();
  redirect("/portal/unlock");
}
