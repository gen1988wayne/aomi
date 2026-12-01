import { SiteAnalytics } from "@/components/SiteAnalytics";

export default function HelpLayout({ children }: LayoutProps<"/help">) {
  return (
    <>
      {children}
      <SiteAnalytics />
    </>
  );
}
