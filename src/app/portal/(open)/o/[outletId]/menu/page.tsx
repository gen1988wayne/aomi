import MenuPage from "@/app/app/o/[outletId]/menu/page";

/** Menu & photos (same as the café screen's Menu, inside the portal: easy on the owner's phone). */
export default async function PortalMenuPage(props: PageProps<"/portal/o/[outletId]/menu">) {
  return <MenuPage {...(props as unknown as PageProps<"/app/o/[outletId]/menu">)} />;
}
