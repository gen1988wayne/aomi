import { redirect } from "next/navigation";

export default async function PortalOutletHome({ params }: PageProps<"/portal/o/[outletId]">) {
  redirect(`/portal/o/${(await params).outletId}/settings`);
}
