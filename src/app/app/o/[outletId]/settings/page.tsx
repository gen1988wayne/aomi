import { SettingsView } from "./SettingsView";

/** Café screen settings: printer, display and own PIN (the rest is in the Backend Portal). */
export default async function SettingsPage({ params, searchParams }: PageProps<"/app/o/[outletId]/settings">) {
  const { outletId } = await params;
  return <SettingsView outletId={outletId} s={(await searchParams).s} area="cafe" />;
}
