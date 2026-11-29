"use client";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { HELP_GROUPS, searchTopics, type HelpGroup } from "@/modules/help/topics";

export type TopicCard = { id: string; group: HelpGroup; title: string; summary: string; text: string };

export function HelpSearch({ topics, outlet }: { topics: TopicCard[]; outlet: string | null }) {
  const t = useTranslations("help");
  const [q, setQ] = useState("");
  const found = searchTopics(topics, q);
  const href = (id: string) => `/help/${id}${outlet ? `?o=${outlet}` : ""}`;
  return (
    <div className="flex flex-col gap-5">
      <input
        className="inp min-h-12 text-lg"
        type="search"
        value={q}
        autoFocus
        placeholder={t("search")}
        aria-label={t("search")}
        onChange={(e) => setQ(e.target.value)}
      />
      {found.length === 0 ? <p className="m-0 text-muted">{t("noResults")}</p> : null}
      {HELP_GROUPS.map((g) => {
        const list = found.filter((x) => x.group === g);
        if (!list.length) return null;
        return (
          <section key={g} className="flex flex-col gap-2.5">
            <h2 className="text-sm font-bold tracking-wide text-muted uppercase">{t(`groups.${g}`)}</h2>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {list.map((x) => (
                <Link key={x.id} href={href(x.id)} className="card flex flex-col gap-1 p-3.5 hover:border-brand">
                  <b>{x.title}</b>
                  <span className="text-sm text-muted">{x.summary}</span>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
