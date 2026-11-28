import { redirect } from "next/navigation";
import { getOutletContext } from "@/modules/tenancy/outlet";

/** Open each role on its own screen: kitchen staff on Kitchen, everyone else on Cashier. */
export default async function OutletHome({ params }: PageProps<"/app/o/[outletId]">) {
  const { outletId } = await params;
  const ctx = await getOutletContext(outletId);
  redirect(`/app/o/${outletId}/${ctx.role === "kitchen" ? "kitchen" : "cashier"}`);
}
