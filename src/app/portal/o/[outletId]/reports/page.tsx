import ReportsPage from "@/app/app/o/[outletId]/reports/page";

/** Full sales reports and exports (same as the café screen's Reports, inside the portal). */
export default async function PortalReportsPage(props: PageProps<"/portal/o/[outletId]/reports">) {
  return <ReportsPage {...(props as unknown as PageProps<"/app/o/[outletId]/reports">)} />;
}
