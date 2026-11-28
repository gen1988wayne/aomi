"use server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import type { ShiftSummary } from "@/modules/cashier/shift";
import { getOutletContext } from "@/modules/tenancy/outlet";
import { can } from "@/modules/tenancy/roles";

/** Full figures of one shift (for viewing or reprinting its report). */
export async function getShiftSummary(outletId: string, shiftId: string): Promise<ShiftSummary | null> {
  const ctx = await getOutletContext(outletId);
  if (!can(ctx.role, "reports.view") || !z.uuid().safeParse(shiftId).success) return null;
  const { data } = await (await createClient())!.rpc("shift_summary", { p_shift: shiftId });
  return (data as ShiftSummary | null) ?? null;
}
