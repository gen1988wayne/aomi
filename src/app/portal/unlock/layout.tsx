import { TopBar } from "@/components/TopBar";

export const metadata = { title: "AOMI Backend Portal", robots: { index: false } };

export default function UnlockLayout({ children }: LayoutProps<"/portal/unlock">) {
  return (
    <div data-theme="light" className="flex min-h-full grow flex-col bg-bg text-ink">
      <TopBar />
      {children}
    </div>
  );
}
