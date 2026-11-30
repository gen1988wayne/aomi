"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import type { OwnerTab } from "./owner-tabs";


export function OwnerTabs({ outletId, tabs }: { outletId: string; tabs: readonly OwnerTab[] }) {
  const t = useTranslations("owner.tabs");
  const path = usePathname();
  // Highlight the tapped tab at once; cleared when the route changes.
  const [tapped, setTapped] = useState<{ href: string; from: string } | null>(null);
  const pending = tapped && tapped.from === path ? tapped.href : null;
  return (
    <nav aria-label="Sections" className="mx-auto flex max-w-[1320px] flex-wrap gap-1 px-[max(3vw,14px)] pt-0.5 pb-2">
      {tabs.map((k) => {
        const href = `/app/o/${outletId}/${k}`;
        const on = pending ? pending === href : path === href || path.startsWith(href + "/");
        return (
          <Link
            key={k}
            href={href}
            aria-current={on ? "page" : undefined}
            onClick={() => setTapped({ href, from: path })}
            className={`min-h-10 flex-none rounded-[10px] px-3 py-2 text-[15px] sm:px-3.5 font-bold ${
              on ? "bg-ink text-bg" : "text-muted"
            }`}
          >
            {t(k)}
          </Link>
        );
      })}
    </nav>
  );
}
