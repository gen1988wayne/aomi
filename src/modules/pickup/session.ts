import "server-only";
import { cookies } from "next/headers";
import { memberCookieName, readMemberSession } from "@/modules/members/auth";
import { loadMemberOutlet, type MemberOutlet } from "@/modules/members/data";
import { outletHas } from "@/modules/plans/server";
import { loadPickupConfig, pickupOpen, type PickupConfig } from "./data";

export type PickupContext = { outlet: MemberOutlet; config: PickupConfig; memberId: string | null };

/** The outlet's pickup page state for this browser: null when pickup is not offered. */
export async function pickupContext(outletId: string): Promise<PickupContext | null> {
  const outlet = await loadMemberOutlet(outletId);
  if (!outlet || !outlet.features.members) return null;
  const config = await loadPickupConfig(outlet.outletId);
  if (!pickupOpen(config)) return null;
  // Self pickup is the Takeaway add-on (free while AOMI runs in pilot mode).
  if (!(await outletHas(outlet.outletId, "takeaway"))) return null;
  const memberId = readMemberSession((await cookies()).get(memberCookieName(outlet.businessId))?.value, outlet.businessId);
  return { outlet, config, memberId };
}
