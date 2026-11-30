import "server-only";
import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEFAULT_PLAN_SETTINGS, readPlanSettings, type PlanSettings } from "./plans";

export type Plans = PlanSettings & { enforced: boolean };

/** Plans & prices set in AOMI Admin (defaults if not set or the database can't be reached). */
export const getPlans = cache(async (): Promise<Plans> => {
  const db = createAdminClient();
  if (!db) return { ...DEFAULT_PLAN_SETTINGS, enforced: false };
  const { data } = await db.from("platform_settings").select("key, value").in("key", ["plans", "enforce_plans"]);
  const get = (k: string) => (data ?? []).find((r) => r.key === k)?.value;
  return { ...readPlanSettings(get("plans")), enforced: get("enforce_plans") === true };
});

/** Does this business have the add-on (any outlet), counting pilot mode? */
export async function businessHas(businessId: string, addon: string): Promise<boolean> {
  const { data } = await createAdminClient()!.rpc("business_has_addon", { p_business: businessId, p_addon: addon });
  return data === true;
}

/** Does this outlet have the add-on, counting pilot mode? */
export async function outletHas(outletId: string, addon: string): Promise<boolean> {
  const { data } = await createAdminClient()!.rpc("has_addon", { p_outlet: outletId, p_addon: addon });
  return data === true;
}
