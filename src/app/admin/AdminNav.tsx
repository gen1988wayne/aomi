"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function AdminNav({
  items,
}: {
  items: { href: string; label: string }[];
}) {
  const path = usePathname();
  return (
    <nav
      aria-label="Admin"
      className="mx-auto flex max-w-[1320px] flex-wrap gap-1 px-[max(3vw,14px)] pb-2"
    >
      {items.map((i) => {
        const on =
          i.href === "/admin" ? path === "/admin" : path.startsWith(i.href);
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={on ? "page" : undefined}
            className={`min-h-10 rounded-[10px] px-3.5 py-2 text-[15px] font-bold ${on ? "bg-white text-[#1f1a17]" : "text-white/70"}`}
          >
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}
