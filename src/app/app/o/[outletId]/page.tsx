import { redirect } from "next/navigation";

export default async function OutletHome({ params }: PageProps<"/app/o/[outletId]">) {
  const { outletId } = await params;
  redirect(`/app/o/${outletId}/menu`);
}
