"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";

export type NavGroup = { group: string; items: { key: string; icon: string; href: string }[] };

/** Portal side menu (a scrolling row on phones). */
export function PortalNav({ groups }: { groups: NavGroup[] }) {
  const t = useTranslations("portal");
  const path = usePathname();
  const s = useSearchParams().get("s");
  const here = (href: string) => {
    const [p, q] = href.split("?s=");
    return path === p && (q ? (s ?? "business") === q : true);
  };
  return (
    <nav aria-label={t("menu")} className="flex gap-1 overflow-x-auto pb-1 [scrollbar-width:none] lg:sticky lg:top-20 lg:flex-col lg:gap-3 lg:overflow-visible">
      {groups.map((g) => (
        <div key={g.group} className="flex flex-none gap-1 lg:flex-col">
          <span className="hidden px-3 text-[11px] font-extrabold tracking-wide text-muted uppercase lg:block">{t(`group.${g.group}`)}</span>
          {g.items.map((i) => (
            <Link
              key={i.key}
              href={i.href}
              aria-current={here(i.href) ? "page" : undefined}
              className={`flex min-h-10 flex-none items-center gap-2 rounded-[10px] px-3 py-2 text-[15px] font-bold whitespace-nowrap ${here(i.href) ? "bg-ink text-bg" : "text-muted hover:bg-soft"}`}
              data-testid={`pnav-${i.key}`}
            >
              <span aria-hidden>{i.icon}</span>
              {t(`item.${i.key}`)}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}
