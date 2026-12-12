"use client";
import Link from "next/link";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, useTransition, type CSSProperties } from "react";
import { browserSessionId, useLocalStore } from "@/lib/local-store";
import { Sheet } from "@/components/Sheet";
import { pickLocalized, type Locale } from "@/modules/i18n/config";
import { mediaUrl } from "@/modules/media/media";
import { priceSelection } from "@/modules/menu/menu";
import { formatMoney } from "@/modules/money";
import { mergeCartLine, type CartLine } from "@/modules/ordering/ordering";
import type { CallKind, CustomerOrder, HeldOrder, PublicItem, PublicTable } from "@/modules/ordering/public";
import { callStaff, placeQrOrder } from "./actions";
import { ItemPicker } from "@/components/ItemPicker";
import { CartLines, MenuHeader, MenuList } from "@/components/customer/MenuParts";
import { CustomerPopup } from "@/components/customer/PopupCard";

const EMPTY_CART: CartLine[] = [];

export function CustomerMenu({ token, data }: { token: string; data: PublicTable }) {
  const t = useTranslations("customer");
  const tt = useTranslations("tables");
  const fmt = useFormatter();
  const locale = useLocale() as Locale;
  const router = useRouter();
  const cur = data.outlet.currency;
  const cartKey = `aomi:cart:${token}`;

  const [storedCart, setCart] = useLocalStore<CartLine[]>(cartKey, EMPTY_CART);
  const [picking, setPicking] = useState<PublicItem | null>(null);
  const [cat, setCat] = useState("all");
  const [cartOpen, setCartOpen] = useState(false);
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [held, setHeld] = useState<HeldOrder[]>([]);
  const [calls, setCalls] = useState<CallKind[]>([]);
  // After everything is paid, ask once (per phone) how it was.
  const [paid, setPaid] = useState(false);
  const [rated, setRated] = useLocalStore<boolean>(`aomi:rated:${token}:${new Date().toISOString().slice(0, 10)}`, false);
  const [calling, setCalling] = useState<CallKind | null>(null);
  const [notice, setNotice] = useState<{ key: string; values?: Record<string, string>; bad?: boolean } | null>(null);
  const noticeText = notice ? t(notice.key as "placed", notice.values as { no: string }) : "";
  const [pending, start] = useTransition();

  // Cart survives a page refresh. Lines whose item left the menu (sold out / removed) are ignored.
  const itemsById = useMemo(() => new Map(data.items.map((i) => [i.id, i])), [data.items]);
  const cart = useMemo(() => storedCart.filter((l) => itemsById.has(l.itemId)), [storedCart, itemsById]);

  const poll = useCallback(async () => {
    try {
      const r = await fetch(`/t/${encodeURIComponent(token)}/status?s=${browserSessionId()}`, { cache: "no-store" });
      if (r.ok) {
        const s = await r.json();
        setOrders(s.orders);
        setPaid(!!s.paid);
        setCalls(s.calls);
        setHeld(s.held ?? []);
      }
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

  const tableName = /^\d+$/.test(data.table.label) ? tt("tableN", { n: data.table.label }) : data.table.label;

  const callKinds = (["waiter", "bill"] as const).filter((k) => data.outlet.features[k === "waiter" ? "callWaiter" : "requestBill"]);

  async function call(kind: CallKind) {
    if (calling || calls.includes(kind)) return;
    setCalling(kind);
    try {
      const r = await callStaff(token, kind);
      if (r.ok) {
        setCalls((c) => [...c, kind]);
        setNotice({ key: kind === "waiter" ? "waiterCalled" : "billRequested" });
      } else {
        setNotice({ key: r.error === "tooMany" ? "errors.tooManyCalls" : "errors.callFailed", bad: true });
      }
    } catch {
      setNotice({ key: "errors.callFailed", bad: true });
    } finally {
      setCalling(null);
    }
  }

  function placeOrder() {
    if (!cart.length) return;
    start(async () => {
      const r = await placeQrOrder(token, browserSessionId(), cart);
      if (r.ok) {
        setCart([]);
        setCartOpen(false);
        setNotice(r.held ? { key: "held" } : { key: "placed", values: { no: r.orderNo } });
        poll();
        // The confirmation and live status are at the top of the page.
        window.scrollTo({ top: 0, behavior: "smooth" });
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

  // Timed QR ran out (or the café only accepts freshly printed QR codes).
  if (data.qr.expired) {
    return (
      <div data-theme={data.outlet.theme} style={{ "--brand": data.outlet.brandColor } as CSSProperties} className="grid min-h-full grow place-items-center bg-bg p-6 text-ink">
        <section className="card flex max-w-sm flex-col items-center gap-3 text-center" data-testid="qr-expired">
          <span className="text-5xl" aria-hidden>
            ⏰
          </span>
          <h1 className="text-2xl font-extrabold">{t("expiredTitle")}</h1>
          <p className="m-0 text-muted">{t(data.qr.timed ? "expiredBody" : "permanentOffBody", { business: data.businessName, table: tableName })}</p>
        </section>
      </div>
    );
  }
  const qrUntil = data.qr.timed && data.qr.expiresAt ? fmt.dateTime(new Date(data.qr.expiresAt), { hour: "numeric", minute: "2-digit" }) : null;

  return (
    <div
      data-theme={data.outlet.theme}
      style={{ "--brand": data.outlet.brandColor } as CSSProperties}
      className="min-h-full grow bg-bg text-ink"
    >
      <div className="mx-auto min-h-screen max-w-[620px] bg-bg pb-28">
        <MenuHeader
          data={data}
          subtitle={qrUntil ? `${tableName} · ${t(data.qr.untilPaid ? "qrUntilPaid" : "qrUntil", { time: qrUntil })}` : tableName}
          action={
            data.outlet.features.members ? (
              <Link href={`/member/${data.outlet.id}?t=${encodeURIComponent(token)}`} className="rounded-full border border-brand px-3 py-1.5 text-sm font-bold whitespace-nowrap text-brand">
                {t("memberButton")}
              </Link>
            ) : null
          }
        />

        {callKinds.length ? (
          <div className={`grid gap-2.5 px-[18px] pt-3.5 ${callKinds.length === 2 ? "grid-cols-2" : "grid-cols-1"}`}>
            {callKinds.map((k) => {
              const waiting = calls.includes(k);
              return (
                <button
                  key={k}
                  className={`btn btn-sec min-h-12 whitespace-normal ${waiting ? "border-ok text-ok" : "border-brand text-brand"}`}
                  aria-pressed={waiting}
                  disabled={calling !== null && !waiting}
                  onClick={() => void call(k)}
                >
                  {waiting ? t(k === "waiter" ? "waiterOnTheWay" : "billOnTheWay") : t(k === "waiter" ? "callWaiter" : "requestBill")}
                </button>
              );
            })}
          </div>
        ) : null}

        {data.outlet.voucherPaths.length ? (
          <div className="flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-[18px] pt-3">
            {data.outlet.voucherPaths.map((v, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={v} src={mediaUrl(v) ?? ""} alt={t("promotion", { n: i + 1 })} className="h-[110px] max-w-[85%] flex-none snap-start rounded-[14px] object-cover" />
            ))}
          </div>
        ) : null}

        {notice ? (
          <p role="status" className={`mx-[18px] mt-3.5 mb-0 rounded-xl bg-soft p-3 text-sm font-semibold ${notice.bad ? "text-bad" : ""}`}>
            {noticeText}
          </p>
        ) : null}

        {paid && !rated && data.outlet.features.feedback ? (
          <section className="card mx-[18px] mt-3.5 flex flex-col items-center gap-2 p-4 text-center" data-testid="ask-feedback">
            <b className="text-[17px]">{t("feedbackAsk")}</b>
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <Link
                  key={n}
                  href={`/f/${data.outlet.id}?t=${encodeURIComponent(token)}&r=${n}`}
                  onClick={() => setRated(true)}
                  aria-label={t("feedbackStars", { n })}
                  className="text-4xl leading-none"
                  data-testid={`ask-star-${n}`}
                >
                  ⭐
                </Link>
              ))}
            </div>
            <button className="text-xs text-muted underline" onClick={() => setRated(true)}>
              {t("feedbackLater")}
            </button>
          </section>
        ) : null}
        {orders.length || held.length ? (
          <section className="card mx-[18px] mt-3.5 p-3.5">
            <h2 className="mb-1.5 text-[17px] font-bold">{t("yourOrders")}</h2>
            {held.map((h) => (
              <div key={h.id} className="flex items-center justify-between gap-2 py-1">
                <span>{t("items", { count: h.itemCount })}</span>
                <span className={`rounded-full px-2.5 py-0.5 text-[13px] font-bold ${h.rejected ? "bg-[color-mix(in_srgb,var(--bad)_14%,transparent)] text-bad" : "bg-soft"}`}>
                  {t(h.rejected ? "heldRejected" : "heldWaiting")}
                </span>
              </div>
            ))}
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

        <MenuList data={data} onPick={setPicking} cat={cat} onCat={setCat} />
          <CustomerPopup
            outletId={data.outlet.id}
            popups={data.popups.list.filter((p) => p.places.includes("table"))}
            today={data.popups.today}
            onItem={(id) => {
              const item = data.items.find((i) => i.id === id);
              if (item) setPicking(item);
            }}
            onCategory={(id) => {
              setCat(id);
              document.getElementById("menu-tabs")?.scrollIntoView({ behavior: "smooth" });
            }}
          />
      </div>

      {count ? (
        <div className="fixed bottom-3.5 left-1/2 z-20 w-[min(590px,calc(100%-28px))] -translate-x-1/2">
          <button className="btn min-h-14 w-full rounded-[14px] text-lg" onClick={() => setCartOpen(true)}>
            {t("viewOrder")} · {count} · {formatMoney(total, cur)}
          </button>
        </div>
      ) : null}

      {picking ? (
        <ItemPicker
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
          <CartLines data={data} cart={cart} onChange={setCart} />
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
