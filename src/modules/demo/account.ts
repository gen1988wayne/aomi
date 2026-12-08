import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import { pinDigest } from "@/modules/cafe/pin";
import { signingKey } from "@/modules/security/secrets";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashPin } from "@/modules/members/auth";
import { DEMO_PAY_QR, DEMO_POPUP_IMAGE, demoMenuPayload } from "./menu";

/** The shared demo login. Its password is derived from a server secret and never shown. */
export const DEMO_EMAIL = "demo@aomi-demo.my";
/** PIN of the sample members (shown in the demo banner so visitors can try logging in). */
export const DEMO_MEMBER_PIN = "1234";
/** ID for the demo Backend Portal (PIN: DEMO_MEMBER_PIN). */
export const DEMO_PORTAL_ID = "demo";

export const isDemoEmail = (email: string | null | undefined) => (email ?? "").toLowerCase() === DEMO_EMAIL;

export function demoPassword(): string {
  return createHmac("sha256", signingKey("demo-login-v1")).update("aomi-demo-login").digest("base64url").slice(0, 32);
}

/** Make sure the demo login exists; returns its user id. */
async function ensureDemoUser(): Promise<string> {
  const admin = createAdminClient();
  if (!admin) throw new Error("Server not configured");
  // The demo business remembers its owner, so this is usually one quick lookup.
  const { data: biz } = await admin.from("businesses").select("created_by").eq("is_demo", true).limit(1).maybeSingle();
  if (biz?.created_by) return biz.created_by;
  const created = await admin.auth.admin.createUser({ email: DEMO_EMAIL, password: demoPassword(), email_confirm: true, user_metadata: { display_name: "Demo" } });
  if (created.data.user) return created.data.user.id;
  for (let page = 1; page <= 20; page++) {
    const { data } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    const u = data.users.find((x) => isDemoEmail(x.email));
    if (u) {
      // Keep the password in step with the server secret.
      await admin.auth.admin.updateUserById(u.id, { password: demoPassword() });
      return u.id;
    }
    if (data.users.length < 200) break;
  }
  throw new Error("Could not create the demo account");
}

/** After the app secret changes, set the demo login's password to the new one. */
export async function resetDemoPassword(): Promise<void> {
  const admin = createAdminClient();
  if (!admin) throw new Error("Server not configured");
  const owner = await ensureDemoUser();
  const { error } = await admin.auth.admin.updateUserById(owner, { password: demoPassword() });
  if (error) throw new Error(`Demo password not updated: ${error.message}`);
}

/** Today's demo cafe (built fresh the first time it's opened each day). Returns the outlet id. */
export async function prepareDemo(): Promise<string> {
  const admin = createAdminClient();
  if (!admin) throw new Error("Server not configured");
  const owner = await ensureDemoUser();
  const { data, error } = await admin.rpc("reset_demo", { p_owner: owner, p_menu: demoMenuPayload(), p_pin_hash: hashPin(DEMO_MEMBER_PIN) });
  if (error || !data) throw new Error(`Demo not ready: ${error?.message ?? "no outlet"}`);
  const outletId = data as string;
  // Self pickup is on in the demo, with a sample QR (rebuilt with the cafe each day).
  const { data: biz } = await admin.from("outlets").select("business_id").eq("id", outletId).single();
  if (biz) {
    // Visitors open the demo Backend Portal (and approve voids) with ID "demo", PIN 1234.
    const salt = randomBytes(16).toString("hex");
    await admin.from("business_members").update({ staff_code: DEMO_PORTAL_ID, pin_salt: salt, pin_hash: pinDigest(salt, DEMO_MEMBER_PIN) }).eq("business_id", biz.business_id).eq("user_id", owner);
    await admin
      .from("pickup_settings")
      .upsert({ outlet_id: outletId, business_id: biz.business_id, enabled: true, pay_qr_path: DEMO_PAY_QR, pay_note: "Demo only · do not pay" }, { onConflict: "outlet_id", ignoreDuplicates: true });
    // A sample pop-up: "New: Matcha Latte → Order now" on the QR menu, pickup page and kiosk.
    const { count } = await admin.from("popups").select("id", { count: "exact", head: true }).eq("outlet_id", outletId);
    const { data: matcha } = await admin.from("menu_items").select("id").eq("outlet_id", outletId).ilike("name", "matcha%").limit(1).maybeSingle();
    if (count === 0 && matcha) {
      await admin.from("popups").insert({
        business_id: biz.business_id,
        outlet_id: outletId,
        title: "New: Matcha Latte 🍵",
        title_ms: "Baharu: Matcha Latte 🍵",
        title_zh: "新品：抹茶拿铁 🍵",
        body: "Smooth Japanese matcha with fresh milk. Try it today!",
        body_ms: "Matcha Jepun yang lembut dengan susu segar. Cubalah hari ini!",
        body_zh: "顺滑日本抹茶配鲜奶，今天就来试试！",
        image_path: DEMO_POPUP_IMAGE,
        action: "item",
        item_id: matcha.id,
        frequency: "day",
      });
    }
  }
  return outletId;
}
