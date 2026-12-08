"use client";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition, type CSSProperties, type ReactNode } from "react";
import { useLocalStore } from "@/lib/local-store";
import { ItemPicker } from "@/components/ItemPicker";
import { Sheet } from "@/components/Sheet";
import { CartLines, cartTotal, MenuHeader, MenuList } from "@/components/customer/MenuParts";
import { CustomerPopup } from "@/components/customer/PopupCard";
import { JoinOrLogin } from "@/app/member/[outletId]/MemberPortal";
import { pickLocalized, type Locale } from "@/modules/i18n/config";
import { mediaUrl } from "@/modules/media/media";
import { resizeImage } from "@/modules/media/resize";
import { formatMoney } from "@/modules/money";
import { mergeCartLine, type CartLine } from "@/modules/ordering/ordering";
import type { PublicItem, PublicMenu } from "@/modules/ordering/public";
import type { MemberPickup } from "@/modules/pickup/data";
import { PICKUP_TIMES, REJECT_REASONS, type PickupTime } from "@/modules/pickup/pickup";
import { cancelPickup, placePickup, uploadPickupReceipt } from "./actions";

const EMPTY_CART: CartLine[] = [];

function Shell({ data, children }: { data: PublicMenu; children: ReactNode }) {
  return (
    <div data-theme={data.outlet.theme} style={{ "--brand": data.outlet.brandColor } as CSSProperties} className="min-h-full grow bg-bg text-ink">
      <div className="mx-auto min-h-screen max-w-[620px] bg-bg pb-28">{children}</div>
    </div>
  );
}

/** Pickup is switched off (or not set up) for this cafe. */
export function PickupClosed({ data }: { data: PublicMenu }) {
  const t = useTranslations("pickup");
  return (
    <Shell data={data}>
      <MenuHeader data={data} subtitle={t("title")} />
      <p className="card mx-[18px] mt-5 text-center font-semibold">{t("closed")}</p>
    </Shell>
  );
}

/** Members only: join or log in first. */
export function PickupGate({ data }: { data: PublicMenu }) {
  const t = useTranslations("pickup");
  return (
    <Shell data={data}>
      <MenuHeader data={data} subtitle={t("title")} />
      <div className="flex flex-col gap-3 px-[18px] pt-4">
        <div className="rounded-xl bg-[color-mix(in_srgb,var(--brand)_12%,transparent)] p-3.5">
          <b className="block text-[17px]">{t("membersOnly")}</b>
          <span className="text-sm text-muted">{t("membersOnlyHint")}</span>
        </div>
        <JoinOrLogin outletId={data.outlet.id} />
      </div>
    </Shell>
  );
}

export function PickupMenu({
  data,
  memberName,
  payQrPath,
  payNote,
  initialPickups,
}: {
  data: PublicMenu;
  memberName: string;
  payQrPath: string;
  payNote: string;
  initialPickups: MemberPickup[];
}) {
  const t = useTranslations("pickup");
  const tc = useTranslations("customer");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const cur = data.outlet.currency;
  const [storedCart, setCart] = useLocalStore<CartLine[]>(`aomi:pickup-cart:${data.outlet.id}`, EMPTY_CART);
  const itemsById = useMemo(() => new Map(data.items.map((i) => [i.id, i])), [data.items]);
  const cart = useMemo(() => storedCart.filter((l) => itemsById.has(l.itemId)), [storedCart, itemsById]);
  const [picking, setPicking] = useState<PublicItem | null>(null);
  const [cat, setCat] = useState("all");
  const [cartOpen, setCartOpen] = useState(false);
  const [when, setWhen] = useState<PickupTime>("asap");
  const [note, setNote] = useState("");
  const [pickups, setPickups] = useState(initialPickups);
  const [paying, setPaying] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();

  const poll = useCallback(async () => {
    try {
      const r = await fetch(`/p/${data.outlet.id}/status`, { cache: "no-store" });
      if (r.ok) setPickups((await r.json()).pickups);
    } catch {}
  }, [data.outlet.id]);
  useEffect(() => {
    const id = setInterval(() => document.visibilityState === "visible" && poll(), 5000);
    return () => clearInterval(id);
  }, [poll]);

  // Buzz once when an order becomes ready to collect.
  const readySeen = useRef(new Set(initialPickups.filter((p) => p.kitchen === "ready").map((p) => p.id)));
  useEffect(() => {
    const fresh = pickups.filter((p) => p.kitchen === "ready" && !readySeen.current.has(p.id));
    fresh.forEach((p) => readySeen.current.add(p.id));
    if (fresh.length) {
      try {
        navigator.vibrate?.([300, 120, 300]);
      } catch {}
    }
  }, [pickups]);

  const count = cart.reduce((s, l) => s + l.qty, 0);
  const subtotal = cartTotal(data, cart);
  const shown = pickups.filter((p) => p.status !== "cancelled");
  const payFor = paying ? pickups.find((p) => p.id === paying) : null;

  function place() {
    if (!cart.length) return;
    start(async () => {
      const r = await placePickup(data.outlet.id, cart, when, note);
      if (r.ok) {
        setCart([]);
        setNote("");
        setCartOpen(false);
        setNotice(null);
        setPickups((ps) => [
          { id: r.pickupId, pickupNo: r.pickupNo, status: "waiting", kitchen: null, total: r.total, itemCount: count, pickupAt: when, rejectReason: null, hasReceipt: false, createdAt: new Date().toISOString() },
          ...ps,
        ]);
        setPaying(r.pickupId);
      } else if (r.error === "soldOut" || r.error === "changed") {
        const name = r.itemId ? pickLocalized(itemsById.get(r.itemId) ?? { name: "" }, "name", locale) : "";
        setCart((c) => c.filter((l) => l.itemId !== r.itemId));
        router.refresh();
        setNotice({ text: tc(r.error === "soldOut" ? "errors.soldOut" : "errors.changed", { name }), bad: true });
      } else if (r.error === "login") {
        router.refresh();
      } else {
        setNotice({ text: t(`errors.${r.error}`), bad: true });
      }
    });
  }

  return (
    <Shell data={data}>
      <MenuHeader
        data={data}
        subtitle={t("hello", { name: memberName })}
        action={
          <Link href={`/member/${data.outlet.id}?p=1`} className="rounded-full border border-brand px-3 py-1.5 text-sm font-bold whitespace-nowrap text-brand">
            {t("myCard")}
          </Link>
        }
      />
      <p className="mx-[18px] mt-3 mb-0 text-sm text-muted">{t("howItWorks")}</p>

      {notice && !cartOpen ? (
        <p role="status" className={`mx-[18px] mt-3 mb-0 rounded-xl bg-soft p-3 text-sm font-semibold ${notice.bad ? "text-bad" : ""}`}>
          {notice.text}
        </p>
      ) : null}

      {shown.length ? (
        <section className="card mx-[18px] mt-3.5 flex flex-col gap-2 p-3.5" data-testid="my-pickups">
          <h2 className="text-[17px] font-bold">{t("yourPickups")}</h2>
          {shown.map((p) => (
            <PickupRow key={p.id} p={p} currency={cur} onPay={() => setPaying(p.id)} />
          ))}
        </section>
      ) : null}

      <MenuList data={data} onPick={setPicking} cat={cat} onCat={setCat} />
          <CustomerPopup
            outletId={data.outlet.id}
            popups={data.popups.list.filter((p) => p.places.includes("pickup"))}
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

      {count ? (
        <div className="fixed bottom-3.5 left-1/2 z-20 w-[min(590px,calc(100%-28px))] -translate-x-1/2">
          <button className="btn min-h-14 w-full rounded-[14px] text-lg" onClick={() => setCartOpen(true)}>
            {tc("viewOrder")} · {count} · {formatMoney(subtotal, cur)}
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
          title={t("cartTitle")}
          onClose={() => setCartOpen(false)}
          footer={
            <button className="btn min-h-14 w-full text-lg" disabled={pending || !cart.length} onClick={place}>
              {pending ? tc("sending") : t("placeOrder")}
            </button>
          }
        >
          {notice?.bad ? (
            <p role="alert" className="m-0 rounded-xl bg-soft p-3 text-sm font-semibold text-bad">
              {notice.text}
            </p>
          ) : null}
          {cart.length === 0 ? <p className="m-0 text-muted">{tc("cartEmpty")}</p> : null}
          <CartLines data={data} cart={cart} onChange={setCart} />
          {cart.length ? (
            <div className="flex justify-between text-lg">
              <b>{t("subtotal")}</b>
              <b className="tabular-nums">{formatMoney(subtotal, cur)}</b>
            </div>
          ) : null}
          <p className="m-0 text-[13px] text-muted">{t("totalNote")}</p>
          <div className="field">
            {t("when")}
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t("when")}>
              {PICKUP_TIMES.map((w) => (
                <button
                  key={w}
                  role="radio"
                  aria-checked={when === w}
                  onClick={() => setWhen(w)}
                  className={`min-h-10 rounded-full border px-3.5 text-sm font-bold ${when === w ? "border-brand bg-brand text-brand-ink" : "border-line bg-card text-ink"}`}
                >
                  {t(`times.${w}`)}
                </button>
              ))}
            </div>
          </div>
          <label className="field">
            {t("note")}
            <input className="inp" value={note} maxLength={120} placeholder={t("notePh")} onChange={(e) => setNote(e.target.value)} />
          </label>
        </Sheet>
      ) : null}

      {payFor ? (
        <PaySheet
          outletId={data.outlet.id}
          pickup={payFor}
          currency={cur}
          qrUrl={mediaUrl(payQrPath) ?? ""}
          payNote={payNote}
          onClose={() => setPaying(null)}
          onDone={(patch) => {
            setPickups((ps) => ps.map((p) => (p.id === payFor.id ? { ...p, ...patch } : p)));
            setPaying(null);
            window.scrollTo({ top: 0, behavior: "smooth" });
            poll();
          }}
        />
      ) : null}
    </Shell>
  );
}

function PickupRow({ p, currency, onPay }: { p: MemberPickup; currency: PublicMenu["outlet"]["currency"]; onPay: () => void }) {
  const t = useTranslations("pickup");
  const state =
    p.status === "accepted"
      ? p.kitchen === "ready"
        ? "ready"
        : p.kitchen === "served"
          ? "collected"
          : "preparing"
      : p.status;
  const tone = {
    waiting: "text-warn",
    checking: "text-warn",
    preparing: "text-brand",
    ready: "text-ok",
    collected: "text-muted",
    rejected: "text-bad",
    cancelled: "text-muted",
  }[state];
  const reason = p.rejectReason && (REJECT_REASONS as readonly string[]).includes(p.rejectReason) ? t(`reasons.${p.rejectReason}`) : p.rejectReason;
  return (
    <div className={`flex flex-col gap-1.5 rounded-xl border p-3 ${state === "ready" ? "border-ok bg-[color-mix(in_srgb,var(--ok)_10%,transparent)]" : "border-line"}`} data-testid="pickup-row">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span>
          <b className="text-lg">{p.pickupNo}</b> · {t("items", { count: p.itemCount })} · <span className="tabular-nums">{formatMoney(p.total, currency)}</span>
        </span>
        <b className={tone}>{t(`state.${state}`)}</b>
      </div>
      <span className="text-sm text-muted">
        {state === "rejected" ? t("rejectedWhy", { reason: reason ?? "" }) : t(`stateHint.${state}`)}
        {p.status === "waiting" || p.status === "checking" || state === "preparing" ? ` · ${t(`times.${p.pickupAt}`)}` : ""}
      </span>
      {p.status === "waiting" || p.status === "checking" ? (
        <button className={`btn min-h-11 ${p.status === "checking" ? "btn-sec" : ""}`} onClick={onPay}>
          {p.status === "waiting" ? t("payNow") : t("changeScreenshot")}
        </button>
      ) : null}
    </div>
  );
}

function PaySheet({
  outletId,
  pickup,
  currency,
  qrUrl,
  payNote,
  onClose,
  onDone,
}: {
  outletId: string;
  pickup: MemberPickup;
  currency: PublicMenu["outlet"]["currency"];
  qrUrl: string;
  payNote: string;
  onClose: () => void;
  onDone: (patch: Partial<MemberPickup>) => void;
}) {
  const t = useTranslations("pickup");
  const [busy, setBusy] = useState<"upload" | "cancel" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);

  async function upload(file: File | undefined) {
    if (!file) return;
    setErr(null);
    setBusy("upload");
    try {
      // Keep the screenshot readable but small (tall phone screenshots are fine at 1600px).
      const img = await resizeImage(file, 1600, 0.85);
      const fd = new FormData();
      fd.set("pickupId", pickup.id);
      fd.set("file", new File([img.blob], `receipt.${img.ext}`, { type: img.type }));
      const r = await uploadPickupReceipt(outletId, fd);
      if (r.ok) onDone({ status: "checking", hasReceipt: true });
      else setErr(t(`errors.${r.error}`));
    } catch {
      setErr(t("errors.unreadable"));
    } finally {
      setBusy(null);
    }
  }

  async function cancel() {
    setBusy("cancel");
    const r = await cancelPickup(outletId, pickup.id);
    setBusy(null);
    if (r.ok) onDone({ status: "cancelled" });
    else setErr(t(`errors.${r.error}`));
  }

  return (
    <Sheet title={t("payTitle", { no: pickup.pickupNo })} onClose={onClose}>
      <div className="flex flex-col items-center gap-1 rounded-xl bg-soft p-3 text-center">
        <span className="text-sm text-muted">{t("amountToPay")}</span>
        <b className="text-3xl tabular-nums" data-testid="pay-amount">
          {formatMoney(pickup.total, currency)}
        </b>
      </div>
      <ol className="m-0 flex list-none flex-col gap-3 p-0">
        <li className="flex flex-col gap-2">
          <b>1. {t("step1")}</b>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qrUrl} alt={t("qrAlt")} className="mx-auto w-full max-w-[280px] rounded-xl border border-line bg-white p-2" />
          {payNote ? <span className="text-center text-sm font-semibold">{payNote}</span> : null}
          <a href={qrUrl} target="_blank" rel="noopener" download className="btn btn-sec min-h-11">
            {t("saveQr")}
          </a>
          <span className="text-[13px] text-muted">{t("saveQrHint")}</span>
        </li>
        <li className="flex flex-col gap-1">
          <b>2. {t("step2", { amount: formatMoney(pickup.total, currency) })}</b>
          <span className="text-[13px] text-muted">{t("step2Hint")}</span>
        </li>
        <li className="flex flex-col gap-2">
          <b>3. {t("step3")}</b>
          <label className={`btn min-h-14 cursor-pointer text-lg ${busy ? "opacity-60" : ""}`}>
            {busy === "upload" ? t("uploading") : pickup.hasReceipt ? t("changeScreenshot") : t("uploadScreenshot")}
            <input type="file" accept="image/*" hidden disabled={!!busy} data-testid="receipt-input" onChange={(e) => upload(e.target.files?.[0])} />
          </label>
        </li>
      </ol>
      {err ? (
        <p role="alert" className="m-0 rounded-xl bg-soft p-3 text-sm font-semibold text-bad">
          {err}
        </p>
      ) : null}
      {confirmCancel ? (
        <div className="flex flex-col gap-2 rounded-xl border border-line p-3">
          <span className="text-sm font-semibold">{t("cancelConfirm")}</span>
          <div className="grid grid-cols-2 gap-2">
            <button className="btn btn-sec" onClick={() => setConfirmCancel(false)}>
              {t("keep")}
            </button>
            <button className="btn bg-bad text-white" disabled={!!busy} onClick={cancel}>
              {t("cancelOrder")}
            </button>
          </div>
        </div>
      ) : (
        <button className="text-sm font-bold text-muted underline" onClick={() => setConfirmCancel(true)}>
          {t("cancelOrder")}
        </button>
      )}
    </Sheet>
  );
}
