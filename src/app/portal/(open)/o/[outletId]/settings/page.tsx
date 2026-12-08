import { SettingsView } from "@/app/app/o/[outletId]/settings/SettingsView";

/** Backend Portal settings: business, taxes, payments, features, staff, loyalty, branding, plan… */
export default async function PortalSettingsPage({ params, searchParams }: PageProps<"/portal/o/[outletId]/settings">) {
  const { outletId } = await params;
  const sp = await searchParams;
  return <SettingsView outletId={outletId} s={sp.s} area="portal" flash={sp.billing} />;
}
