"use client";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition, type ReactNode } from "react";
import { setLocale } from "@/app/actions";
import { LOCALE_LABELS, pickLocalized, type Locale } from "@/modules/i18n/config";
import { mediaUrl } from "@/modules/media/media";
import { formatMoney } from "@/modules/money";
import type { PublicItem, PublicMenu } from "@/modules/ordering/public";
import { priceSelection } from "@/modules/menu/menu";
import type { CartLine } from "@/modules/ordering/ordering";
import { Qty } from "@/components/ItemPicker";

/** Cover photo with language switch, logo, cafe name and a subtitle (table name / "Self pickup"). */
export function MenuHeader({ data, subtitle, action }: { data: PublicMenu; subtitle: string; action?: ReactNode }) {
  const locale = useLocale() as Locale;
  const [, start] = useTransition();
  const cover = mediaUrl(data.outlet.coverPath);
  const logo = mediaUrl(data.outlet.logoPath);
  return (
    <>
      <div
        className="relative h-[190px] bg-cover bg-center"
        style={{
          backgroundImage: cover ? `url("${cover}")` : "linear-gradient(135deg, var(--brand), color-mix(in srgb, var(--brand) 55%, #000))",
        }}
      >
        {data.outlet.languages.locales.length > 1 ? (
          <div className="absolute top-3 right-3 flex gap-1 rounded-xl bg-black/45 p-1">
            {data.outlet.languages.locales.map((l) => (
              <button
                key={l}
                className={`min-h-[34px] rounded-[9px] px-2.5 py-1.5 text-[13px] font-bold ${l === locale ? "bg-white text-[#1f1a17]" : "text-white"}`}
                aria-pressed={l === locale}
                onClick={() => {
                  const fd = new FormData();
                  fd.set("locale", l);
                  start(() => setLocale(fd));
                }}
              >
                {LOCALE_LABELS[l]}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="relative -mt-[34px] flex items-center gap-3.5 px-[18px]">
        <div
          className="grid size-[72px] flex-none place-items-center rounded-[18px] border-[3px] border-card bg-card bg-contain bg-center bg-no-repeat text-[28px] font-extrabold text-brand shadow"
          style={logo ? { backgroundImage: `url("${logo}")` } : undefined}
        >
          {logo ? "" : data.businessName.slice(0, 1)}
        </div>
        <div className="pt-[34px]">
          <h1 className="text-[17px] font-bold">{data.businessName}</h1>
          <div className="text-[13px] text-muted">{subtitle}</div>
        </div>
        {action ? <div className="mt-[34px] ml-auto">{action}</div> : null}
      </div>
    </>
  );
}

/** Category tabs and the list of items; tapping an item calls onPick. */
/** cat/onCat: optional outside control of the category tab (e.g. a pop-up's "See menu" button). */
export function MenuList({ data, onPick, cat: outsideCat, onCat }: { data: PublicMenu; onPick: (item: PublicItem) => void; cat?: string; onCat?: (cat: string) => void }) {
  const t = useTranslations("customer");
  const locale = useLocale() as Locale;
  const [ownCat, setOwnCat] = useState<string>("all");
  const cat = outsideCat ?? ownCat;
  const setCat = onCat ?? setOwnCat;
  const cur = data.outlet.currency;
  const sections = data.categories.filter((c) => data.items.some((i) => i.categoryId === c.id));
  const loose = data.items.filter((i) => !i.categoryId || !data.categories.some((c) => c.id === i.categoryId));
  const shown = cat === "all" ? data.items : cat === "none" ? loose : data.items.filter((i) => i.categoryId === cat);
  return (
    <>
      {data.promotions.length ? (
        <div className="mx-[18px] mt-3.5 flex flex-col gap-1 rounded-xl bg-[color-mix(in_srgb,var(--ok)_14%,transparent)] p-3" data-testid="promo-banner">
          {data.promotions.map((p, i) => (
            <b key={i} className="text-sm">
              🎉 {t("promoLine", { name: pickLocalized(p, "name", locale), pct: p.percentBp / 100, until: p.to })}
            </b>
          ))}
        </div>
      ) : null}
      <div role="tablist" id="menu-tabs" className="sticky top-0 scroll-mt-2 z-[5] flex gap-2 overflow-x-auto bg-bg px-[18px] pt-3.5 pb-1.5 [scrollbar-width:none]">
        {[
          { id: "all", label: t("all") },
          ...sections.map((c) => ({ id: c.id, label: pickLocalized(c, "name", locale) })),
          ...(loose.length && sections.length ? [{ id: "none", label: t("other") }] : []),
        ].map((c) => (
          <button
            key={c.id}
            role="tab"
            aria-selected={cat === c.id}
            onClick={() => setCat(c.id)}
            className={`min-h-10 flex-none rounded-full border px-3.5 py-2 text-sm font-bold ${cat === c.id ? "border-brand bg-brand text-brand-ink" : "border-line bg-card"}`}
          >
            {c.label}
          </button>
        ))}
      </div>
      {shown.length ? (
        shown.map((i) => {
          const nm = pickLocalized(i, "name", locale);
          const photo = mediaUrl(i.photoPath);
          return (
            <button
              key={i.id}
              onClick={() => onPick(i)}
              className={`grid w-full gap-3 border-b border-line px-[18px] py-3.5 text-left ${photo ? "grid-cols-[minmax(0,1fr)_96px]" : "grid-cols-1"}`}
            >
              <div>
                <b>{nm}</b>
                {nm !== i.name ? <div className="text-[13px] text-muted">{i.name}</div> : null}
                {i.description ? <div className="text-[13px] text-muted">{i.description}</div> : null}
                <div className="mt-1.5 font-bold tabular-nums">
                  {i.basePrice ? <s className="mr-1.5 font-normal text-muted">{formatMoney(i.basePrice, cur)}</s> : null}
                  <span className={i.basePrice ? "text-ok" : ""}>{formatMoney(i.price, cur)}</span>
                </div>
              </div>
              {photo ? <div className="size-24 rounded-[14px] bg-soft bg-cover bg-center" style={{ backgroundImage: `url("${photo}")` }} /> : null}
            </button>
          );
        })
      ) : (
        <p className="px-[18px] py-5 text-muted">{t("menuEmpty")}</p>
      )}
      {data.showPoweredBy ? <p className="p-4 text-center text-[13px] text-muted">{t("poweredBy")}</p> : null}
    </>
  );
}

/** The lines in the cart sheet, with +/− to change quantities. */
export function CartLines({ data, cart, onChange }: { data: PublicMenu; cart: CartLine[]; onChange: (cart: CartLine[]) => void }) {
  const locale = useLocale() as Locale;
  const cur = data.outlet.currency;
  const itemsById = new Map(data.items.map((i) => [i.id, i]));
  return cart.map((l, k) => {
    const item = itemsById.get(l.itemId);
    if (!item) return null;
    const p = priceSelection(item.price, item.optionGroups, l.selection);
    const opts = item.optionGroups.flatMap((g, gi) => (l.selection[gi] ?? []).map((ci) => pickLocalized(g.choices[ci], "name", locale)));
    return (
      <div key={`${l.itemId}-${k}`} className="flex items-start gap-2.5 border-b border-line pb-2.5">
        <div className="grow">
          <b>{pickLocalized(item, "name", locale)}</b>
          {opts.length ? <div className="text-[13px] text-muted">{opts.join(", ")}</div> : null}
          {l.note ? <div className="text-[13px] text-muted">“{l.note}”</div> : null}
          <div className="text-[13px] font-bold tabular-nums">{p.ok ? formatMoney(p.unitPrice * l.qty, cur) : ""}</div>
        </div>
        <Qty value={l.qty} onChange={(q) => onChange(q <= 0 ? cart.filter((_, j) => j !== k) : cart.map((x, j) => (j === k ? { ...x, qty: q } : x)))} />
      </div>
    );
  });
}

/** Cart total from the menu's prices (the server prices again when ordering). */
export function cartTotal(data: PublicMenu, cart: CartLine[]): number {
  const itemsById = new Map(data.items.map((i) => [i.id, i]));
  return cart.reduce((s, l) => {
    const item = itemsById.get(l.itemId);
    const p = item ? priceSelection(item.price, item.optionGroups, l.selection) : null;
    return s + (p?.ok ? p.unitPrice * l.qty : 0);
  }, 0);
}
