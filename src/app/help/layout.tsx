import { SiteAnalytics } from "@/components/SiteAnalytics";

export default function HelpLayout({ children }: LayoutProps<"/help">) {
  return (
    <div className="site contents">
      {children}
      <SiteAnalytics />
    </div>
  );
}
