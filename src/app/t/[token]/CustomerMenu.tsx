"use client";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, useTransition, type CSSProperties } from "react";
import { browserSessionId, useLocalStore } from "@/lib/local-store";
import { setLocale } from "@/app/actions";
import { Sheet } from "@/components/Sheet";
import { LOCALES, LOCALE_LABELS, pickLocalized, type Locale } from "@/modules/i18n/config";
import { mediaUrl } from "@/modules/media/media";
import { priceSelection, toggleChoice, type Selection } from "@/modules/menu/menu";
import { formatMoney } from "@/modules/money";
import { MAX_QTY, mergeCartLine, type CartLine } from "@/modules/ordering/ordering";
import type { CustomerOrder, PublicItem, PublicTable } from "@/modules/ordering/public";
import { placeQrOrder } from "./actions";

const EMPTY_CART: CartLine[] = [];

export function CustomerMenu({ token, data }: { token: string; data: PublicTable }) {
  const t = useTranslations("customer");
  const tt = useTranslations("tables");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const cur = data.outlet.currency;
  const cartKey = `aomi:cart:${token}`;

  const [cat, setCat] = useState<string>("all");
  const [storedCart, setCart] = useLocalStore<CartLine[]>(cartKey, EMPTY_CART);
  const [picking, setPicking] = useState<PublicItem | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [notice, setNotice] = useState<{ key: string; values?: Record<string, string>; bad?: boolean } | null>(null);
  const noticeText = notice ? t(notice.key as "placed", notice.values as { no: string }) : "";
  const [pending, start] = useTransition();

  // Cart survives a page refresh. Lines whose item left the menu (sold out / removed) are ignored.
  const itemsById = useMemo(() => new Map(data.items.map((i) => [i.id, i])), [data.items]);
  const cart = useMemo(() => storedCart.filter((l) => itemsById.has(l.itemId)), [storedCart, itemsById]);

  const poll = useCallback(async () => {
    try {
      const r = await fetch(`/t/${encodeURIComponent(token)}/status?s=${browserSessionId()}`, { cache: "no-store" });
      if (r.ok) setOrders((await r.json()).orders);
    } catch {}
  }, [token]);
  useEffect(() => {
    const first = setTimeout(poll, 0);
    const id = setInterval(() => document.visibilityState === "visible" && poll(), 5000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [poll]);

  const linePrice = (l: CartLine) => {
    const item = itemsById.get(l.itemId);
    if (!item) return 0;
    const p = priceSelection(item.price, item.optionGroups, l.selection);
    return p.ok ? p.unitPrice * l.qty : 0;
  };
  const count = cart.reduce((s, l) => s + l.qty, 0);
  const total = cart.reduce((s, l) => s + linePrice(l), 0);

  const sections = data.categories.filter((c) => data.items.some((i) => i.categoryId === c.id));
  const loose = data.items.filter((i) => !i.categoryId || !data.categories.some((c) => c.id === i.categoryId));
  const shown = cat === "all" ? data.items : cat === "none" ? loose : data.items.filter((i) => i.categoryId === cat);
  const tableName = /^\d+$/.test(data.table.label) ? tt("tableN", { n: data.table.label }) : data.table.label;
  const cover = mediaUrl(data.outlet.coverPath);
  const logo = mediaUrl(data.outlet.logoPath);

  function placeOrder() {
    if (!cart.length) return;
    start(async () => {
      const r = await placeQrOrder(token, browserSessionId(), cart);
      if (r.ok) {
        setCart([]);
        setCartOpen(false);
        setNotice({ key: "placed", values: { no: r.orderNo } });
        poll();
      } else {
        if (r.error === "soldOut" || r.error === "changed") {
          const name = r.itemId ? pickLocalized(itemsById.get(r.itemId) ?? { name: "" }, "name", locale) : "";
          setCart((c) => c.filter((l) => l.itemId !== r.itemId));
          router.refresh();
          setNotice({ key: r.error === "soldOut" ? "errors.soldOut" : "errors.changed", values: { name }, bad: true });
        } else {
          setNotice({ key: `errors.${r.error}`, bad: true });
        }
      }
    });
  }

  return (
    <div
      data-theme={data.outlet.theme}
      style={{ "--brand": data.outlet.brandColor } as CSSProperties}
      className="min-h-full grow bg-bg text-ink"
    >
      <div className="mx-auto min-h-screen max-w-[620px] bg-bg pb-28">
        <div
          className="relative h-[190px] bg-cover bg-center"
          style={{
            backgroundImage: cover
              ? `url("${cover}")`
              : "linear-gradient(135deg, var(--brand), color-mix(in srgb, var(--brand) 55%, #000))",
          }}
        >
          <div className="absolute top-3 right-3 flex gap-1 rounded-xl bg-black/45 p-1">
            {LOCALES.map((l) => (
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
            <div className="text-[13px] text-muted">{tableName}</div>
          </div>
        </div>

        {notice ? (
          <p role="status" className={`mx-[18px] mt-3.5 mb-0 rounded-xl bg-soft p-3 text-sm font-semibold ${notice.bad ? "text-bad" : ""}`}>
            {noticeText}
          </p>
        ) : null}

        {orders.length ? (
          <section className="card mx-[18px] mt-3.5 p-3.5">
            <h2 className="mb-1.5 text-[17px] font-bold">{t("yourOrders")}</h2>
            {orders.map((o) => (
              <div key={o.id} className="flex items-center justify-between py-1">
                <span>
                  {t("orderNo")} <b>{o.orderNo}</b> · {t("items", { count: o.itemCount })}
                </span>
                <StatusPill status={o.status} />
              </div>
            ))}
          </section>
        ) : null}

        <div role="tablist" className="sticky top-0 z-[5] flex gap-2 overflow-x-auto bg-bg px-[18px] pt-3.5 pb-1.5 [scrollbar-width:none]">
          {[{ id: "all", label: t("all") }, ...sections.map((c) => ({ id: c.id, label: pickLocalized(c, "name", locale) })), ...(loose.length && sections.length ? [{ id: "none", label: t("other") }] : [])].map((c) => (
            <button
              key={c.id}
              role="tab"
              aria-selected={cat === c.id}
              onClick={() => setCat(c.id)}
              className={`min-h-10 flex-none rounded-full border px-3.5 py-2 text-sm font-bold ${
                cat === c.id ? "border-brand bg-brand text-brand-ink" : "border-line bg-card"
              }`}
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
                onClick={() => setPicking(i)}
                className="grid w-full grid-cols-[minmax(0,1fr)_96px] gap-3 border-b border-line px-[18px] py-3.5 text-left"
              >
                <div>
                  <b>{nm}</b>
                  {nm !== i.name ? <div className="text-[13px] text-muted">{i.name}</div> : null}
                  {i.description ? <div className="text-[13px] text-muted">{i.description}</div> : null}
                  <div className="mt-1.5 font-bold tabular-nums">{formatMoney(i.price, cur)}</div>
                </div>
                <div className="size-24 rounded-[14px] bg-soft bg-cover bg-center" style={photo ? { backgroundImage: `url("${photo}")` } : undefined} />
              </button>
            );
          })
        ) : (
          <p className="px-[18px] py-5 text-muted">{t("menuEmpty")}</p>
        )}
        {data.showPoweredBy ? <p className="p-4 text-center text-[13px] text-muted">{t("poweredBy")}</p> : null}
      </div>

      {count ? (
        <div className="fixed bottom-3.5 left-1/2 z-20 w-[min(590px,calc(100%-28px))] -translate-x-1/2">
          <button className="btn min-h-14 w-full rounded-[14px] text-lg" onClick={() => setCartOpen(true)}>
            {t("viewOrder")} · {count} · {formatMoney(total, cur)}
          </button>
        </div>
      ) : null}

      {picking ? (
        <PickSheet
          item={picking}
          currency={cur}
          onClose={() => setPicking(null)}
          onAdd={(line) => {
            setCart((c) => mergeCartLine(c, line));
            setPicking(null);
            setNotice(null);
          }}
        />
      ) : null}

      {cartOpen ? (
        <Sheet
          title={t("yourCart")}
          onClose={() => setCartOpen(false)}
          footer={
            <button className="btn min-h-14 w-full text-lg" disabled={pending || !cart.length} onClick={placeOrder}>
              {pending ? t("sending") : t("placeOrder")}
            </button>
          }
        >
          {notice?.bad ? (
            <p role="alert" className="m-0 rounded-xl bg-soft p-3 text-sm font-semibold text-bad">
              {noticeText}
            </p>
          ) : null}
          {cart.length === 0 ? <p className="m-0 text-muted">{t("cartEmpty")}</p> : null}
          {cart.map((l, k) => {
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
                <Qty
                  value={l.qty}
                  onChange={(q) => setCart(q <= 0 ? cart.filter((_, j) => j !== k) : cart.map((x, j) => (j === k ? { ...x, qty: q } : x)))}
                />
              </div>
            );
          })}
          {cart.length ? (
            <div className="flex justify-between text-lg">
              <b>{t("total")}</b>
              <b className="tabular-nums">{formatMoney(total, cur)}</b>
            </div>
          ) : null}
          <p className="m-0 text-[13px] text-muted">{t("taxNote")}</p>
        </Sheet>
      ) : null}
    </div>
  );
}

function StatusPill({ status }: { status: CustomerOrder["status"] }) {
  const t = useTranslations("customer.status");
  const cls = {
    new: "bg-[color-mix(in_srgb,var(--bad)_15%,transparent)] text-bad",
    preparing: "bg-[color-mix(in_srgb,var(--warn)_18%,transparent)] text-warn",
    ready: "bg-[color-mix(in_srgb,var(--brand)_16%,transparent)] text-brand",
    served: "bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] text-ok",
  }[status];
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${cls}`}>{t(status)}</span>;
}

function Qty({ value, onChange, min = 0 }: { value: number; onChange: (v: number) => void; min?: number }) {
  const t = useTranslations("customer");
  return (
    <div className="flex items-center gap-2.5">
      <button className="size-10 rounded-full bg-soft text-xl font-extrabold" aria-label={t("less")} disabled={value <= min} onClick={() => onChange(value - 1)}>
        −
      </button>
      <b className="min-w-[2ch] text-center">{value}</b>
      <button className="size-10 rounded-full bg-soft text-xl font-extrabold" aria-label={t("more")} disabled={value >= MAX_QTY} onClick={() => onChange(value + 1)}>
        +
      </button>
    </div>
  );
}

function PickSheet({
  item,
  currency,
  onClose,
  onAdd,
}: {
  item: PublicItem;
  currency: PublicTable["outlet"]["currency"];
  onClose: () => void;
  onAdd: (line: CartLine) => void;
}) {
  const t = useTranslations("customer");
  const locale = useLocale() as Locale;
  const [sel, setSel] = useState<Selection>(item.optionGroups.map(() => []));
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState("");
  const [missing, setMissing] = useState<number | null>(null);
  const priced = priceSelection(item.price, item.optionGroups, sel);
  const unit = item.price + item.optionGroups.reduce((s, g, gi) => s + (sel[gi] ?? []).reduce((a, ci) => a + g.choices[ci].price, 0), 0);
  const photo = mediaUrl(item.photoPath);

  function add() {
    if (!priced.ok) {
      setMissing(priced.issues[0].group);
      return;
    }
    onAdd({ itemId: item.id, selection: sel, qty, note: note.trim() });
  }

  return (
    <Sheet
      title={pickLocalized(item, "name", locale)}
      onClose={onClose}
      footer={
        <button className="btn min-h-14 w-full text-lg" onClick={add}>
          {t("addToOrder")} · {formatMoney(unit * qty, currency)}
        </button>
      }
    >
      {photo ? <div className="h-[200px] rounded-[14px] bg-cover bg-center" style={{ backgroundImage: `url("${photo}")` }} /> : null}
      {item.description ? <p className="m-0 text-muted">{item.description}</p> : null}
      {item.optionGroups.map((g, gi) => (
        <div key={gi} className="flex flex-col gap-2" role={g.maxPicks > 1 ? "group" : "radiogroup"} aria-label={pickLocalized(g, "name", locale)}>
          <div className="flex items-center justify-between">
            <b>{pickLocalized(g, "name", locale)}</b>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                g.required ? "bg-[color-mix(in_srgb,var(--bad)_15%,transparent)] text-bad" : "bg-soft text-muted"
              }`}
            >
              {g.required ? t("required") : t("optional")}
              {g.maxPicks > 1 ? ` · ${t("upTo", { n: g.maxPicks })}` : ""}
            </span>
          </div>
          {missing === gi ? <p role="alert" className="m-0 text-sm font-semibold text-bad">{t("pleaseChoose")}</p> : null}
          {g.choices.map((c, ci) => {
            const on = (sel[gi] ?? []).includes(ci);
            return (
              <button
                key={ci}
                role={g.maxPicks > 1 ? "checkbox" : "radio"}
                aria-checked={on}
                onClick={() => {
                  setSel((s) => toggleChoice(item.optionGroups, s, gi, ci));
                  if (missing === gi) setMissing(null);
                }}
                className={`flex min-h-12 items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left ${
                  on ? "border-brand bg-[color-mix(in_srgb,var(--brand)_8%,transparent)]" : "border-line"
                }`}
              >
                <span className="grow">{pickLocalized(c, "name", locale)}</span>
                {c.price ? <span className="font-bold tabular-nums">+{formatMoney(c.price, currency)}</span> : null}
              </button>
            );
          })}
        </div>
      ))}
      <label className="field">
        {t("note")}
        <input className="inp" value={note} maxLength={120} placeholder={t("notePh")} onChange={(e) => setNote(e.target.value)} />
      </label>
      <Qty value={qty} min={1} onChange={setQty} />
    </Sheet>
  );
}
