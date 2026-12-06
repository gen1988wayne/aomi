"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";
import type { TableCall } from "@/modules/cashier/data";
import { LATE_MIN, tableCard, type GridEntry, type TableCardInfo, type TableLook } from "@/modules/cashier/view";
import type { OrderStatus } from "@/modules/kitchen/tickets";
import { formatMoney, type CurrencyCode } from "@/modules/money";

type Filter = "all" | "busy" | "free" | "needs";

const CARD: Record<TableLook, string> = {
  free: "border-dashed border-line bg-transparent",
  busy: "border-2 border-brand bg-card",
  ready: "border-2 border-ok bg-[color-mix(in_srgb,var(--ok)_8%,var(--card))]",
  bill: "border-2 border-warn bg-[color-mix(in_srgb,var(--warn)_9%,var(--card))]",
  waiter: "border-2 border-bad bg-card shadow-[0_0_0_4px_color-mix(in_srgb,var(--bad)_25%,transparent)]",
};
const BADGE: Record<TableLook, string> = {
  free: "bg-soft text-muted",
  busy: "bg-brand text-brand-ink",
  ready: "bg-ok text-bg",
  bill: "bg-warn text-bg",
  waiter: "bg-bad text-bg",
};
const STEP: Record<OrderStatus, string> = { new: "bg-bad", preparing: "bg-[#f59e0b]", ready: "bg-ok", served: "bg-line" };

/** The cashier's home: today at a glance, then every table as a big numbered card. */
export function TableBoard({
  grid,
  tableLabels,
  calls,
  now,
  currency,
  disabled,
  onOpen,
  tableName,
}: {
  grid: GridEntry[];
  /** Labels of the outlet's dining tables (the rest are counter / takeaway / kiosk bills). */
  tableLabels: Set<string>;
  calls: TableCall[];
  now: number;
  currency: CurrencyCode;
  disabled: boolean;
  onOpen: (g: GridEntry) => void;
  tableName: (label: string) => string;
}) {
  const t = useTranslations("cashier.board");
  const [filter, setFilter] = useState<Filter>("all");

  const cards = grid.map((g) => ({ g, info: tableCard(g.bill, calls.filter((c) => c.tableLabel === g.label), now) }));
  const tables = cards.filter((c) => tableLabels.has(c.g.label));
  const counter = cards.filter((c) => !tableLabels.has(c.g.label));
  const busy = cards.filter((c) => c.g.bill);
  const orders = busy.flatMap((c) => c.info.steps);
  const kitchen = { new: orders.filter((s) => s === "new").length, cooking: orders.filter((s) => s === "preparing").length, ready: orders.filter((s) => s === "ready").length };
  const count: Record<Filter, number> = {
    all: tables.length,
    busy: tables.filter((c) => c.g.bill).length,
    free: tables.filter((c) => !c.g.bill).length,
    needs: cards.filter((c) => c.info.needsYou).length,
  };
  const keep = (c: { g: GridEntry; info: TableCardInfo }) =>
    filter === "all" || (filter === "busy" ? !!c.g.bill : filter === "free" ? !c.g.bill : c.info.needsYou);
  const shownTables = tables.filter(keep);
  const shownCounter = counter.filter((c) => filter !== "free" && keep(c));

  const dur = (min: number) => (min < 60 ? t("dur.min", { min }) : t("dur.hours", { h: Math.floor(min / 60), m: min % 60 }));
  const card = ({ g, info }: { g: GridEntry; info: TableCardInfo }, isTable: boolean) => {
    const b = g.bill;
    const kiosk = b?.orders.some((o) => o.source === "kiosk");
    const tag =
      info.look === "waiter" ? ["bg-[color-mix(in_srgb,var(--bad)_14%,transparent)] text-bad", `🔔 ${t("tag.waiter")}`]
      : info.look === "bill" ? ["bg-[color-mix(in_srgb,var(--warn)_18%,transparent)] text-warn", `🧾 ${t("tag.bill")}`]
      : info.look === "ready" ? ["bg-[color-mix(in_srgb,var(--ok)_16%,transparent)] text-ok", `✓ ${t("tag.ready")}`]
      : info.newCount ? ["bg-[color-mix(in_srgb,var(--bad)_12%,transparent)] text-bad", t("tag.new", { count: info.newCount })]
      : null;
    const late = info.waitingMin !== null && info.waitingMin >= LATE_MIN;
    const short = g.label.length <= 3;
    return (
      <button
        key={g.label}
        disabled={disabled}
        onClick={() => onOpen(g)}
        aria-label={tableName(g.label)}
        data-testid="table-card"
        data-look={info.look}
        className={`flex min-h-[7.5rem] flex-col gap-1 rounded-[18px] border p-3 text-left transition active:scale-[.98] disabled:opacity-40 ${CARD[info.look]}`}
      >
        {isTable ? (
          <span className="flex items-start justify-between gap-1.5">
            <span className={`grid h-12 min-w-12 flex-none place-items-center rounded-[14px] px-2 font-extrabold tabular-nums ${short ? "text-2xl" : "text-base"} ${BADGE[info.look]}`}>{g.label}</span>
            {tag ? <span className={`rounded-xl px-2 py-0.5 text-right text-[11.5px] leading-snug font-extrabold ${tag[0]}`}>{tag[1]}</span> : null}
          </span>
        ) : (
          <span className={`flex h-12 max-w-full items-center gap-1.5 self-stretch truncate rounded-[14px] px-3 text-base font-extrabold ${BADGE[info.look === "free" ? "busy" : info.look]}`}>
            <span aria-hidden>{kiosk ? "🖥" : "🥡"}</span>
            <span className="truncate">{g.label}</span>
          </span>
        )}
        {!isTable && tag ? <span className={`self-start rounded-xl px-2 py-0.5 text-[11.5px] font-extrabold ${tag[0]}`}>{tag[1]}</span> : null}
        {b ? (
          <>
            <span className="mt-1 text-xl font-extrabold tabular-nums">{formatMoney(b.subtotal, currency)}</span>
            <span className="text-[12.5px] text-muted">
              {t("orders", { count: b.orders.length })} ·{" "}
              {info.waitingMin !== null ? (
                <span className={late ? "font-bold text-bad" : ""}>{t("waiting", { time: dur(info.waitingMin) })}</span>
              ) : (
                t(isTable ? "seated" : "since", { time: dur(info.seatedMin) })
              )}
            </span>
            <span className="mt-auto flex gap-1 pt-1" aria-hidden>
              {info.steps.slice(-6).map((s, i) => (
                <span key={i} className={`h-1.5 flex-1 rounded-full ${STEP[s]}`} />
              ))}
            </span>
          </>
        ) : (
          <span className="mt-auto text-[13px] text-muted">{info.look === "free" ? t("free") : t("freeCalling")}</span>
        )}
      </button>
    );
  };

  const grid6 = "grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(46%,150px),1fr))]";
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
      <div className="-mx-1 flex min-w-0 grow gap-2 overflow-x-auto px-1 pb-0.5" role="tablist" aria-label={t("filterLabel")}>
        {(["all", "busy", "free", "needs"] as const).map((k) => (
          <button
            key={k}
            role="tab"
            aria-selected={filter === k}
            onClick={() => setFilter(k)}
            data-testid={`filter-${k}`}
            className={`flex-none rounded-full border px-3.5 py-2 text-sm font-bold whitespace-nowrap ${filter === k ? "border-ink bg-ink text-bg" : "border-line bg-card"} ${k === "needs" && count.needs && filter !== k ? "border-bad text-bad" : ""}`}
          >
            {k === "needs" ? "🔔 " : ""}
            {t(`filter.${k}`)} <span className="ml-0.5 opacity-60">{count[k]}</span>
          </button>
        ))}
      </div>
      <span className={`rounded-full bg-soft px-3 py-1.5 text-[13px] font-bold whitespace-nowrap ${kitchen.ready ? "text-ok" : "text-muted"}`} data-testid="kitchen-line">
        🍳 {kitchen.new + kitchen.cooking + kitchen.ready ? t("kitchenCounts", kitchen) : t("kitchenIdle")}
      </span>
      </div>

      {shownTables.length ? (
        <section className="flex flex-col gap-2" aria-label={t("tables")}>
          {counter.length ? <h3 className="text-[13px] font-bold tracking-wide text-muted uppercase">{t("tables")}</h3> : null}
          <div className={grid6}>{shownTables.map((c) => card(c, true))}</div>
        </section>
      ) : null}
      {shownCounter.length ? (
        <section className="flex flex-col gap-2" aria-label={t("counter")} data-testid="counter-bills">
          <h3 className="text-[13px] font-bold tracking-wide text-muted uppercase">{t("counter")}</h3>
          <div className={grid6}>{shownCounter.map((c) => card(c, false))}</div>
        </section>
      ) : null}
      {!shownTables.length && !shownCounter.length ? <p className="m-0 rounded-2xl bg-soft p-4 text-center text-sm text-muted">{t(`empty.${filter}`)}</p> : null}

      <div className="flex flex-wrap gap-x-3.5 gap-y-1 text-[12.5px] text-muted">
        {(
          [
            ["bg-brand", "eating"],
            ["bg-ok", "ready"],
            ["bg-warn", "bill"],
            ["bg-bad", "calling"],
          ] as const
        ).map(([c, k]) => (
          <span key={k} className="flex items-center gap-1.5">
            <i className={`inline-block size-2.5 rounded-[3px] ${c}`} />
            {t(`legend.${k}`)}
          </span>
        ))}
        <span>{t("legend.bar")}</span>
      </div>
    </div>
  );
}
