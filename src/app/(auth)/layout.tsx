import { SiteAnalytics } from "@/components/SiteAnalytics";
import { TopBar } from "@/components/TopBar";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="site contents">
      <TopBar />
      <main className="mx-auto w-full max-w-md px-4 py-10">{children}</main>
      <SiteAnalytics />
    </div>
  );
}
