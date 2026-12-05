"use client";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition, type CSSProperties } from "react";
import { setLocale } from "@/app/actions";
import { ItemPicker } from "@/components/ItemPicker";
import { CartLines, cartTotal, MenuList } from "@/components/customer/MenuParts";
import { CustomerPopup } from "@/components/customer/PopupCard";
import { LOCALE_LABELS, pickLocalized, type Locale } from "@/modules/i18n/config";
import { mediaUrl } from "@/modules/media/media";
import { formatMoney } from "@/modules/money";
import { mergeCartLine, type CartLine } from "@/modules/ordering/ordering";
import type { PublicItem, PublicMenu } from "@/modules/ordering/public";
import { placeKioskOrder } from "./actions";

type Phase = "start" | "mode" | "menu" | "review" | "done";

/** Back to the start screen after this long without a touch (menu, cart) or on the "done" screen. */
const IDLE_MS = 90_000;
const DONE_MS = 25_000;

/**
 * Self-order kiosk: Tap to order → dine in / take away → menu → review + name
 * → big order number "pay at the counter". Resets itself when left alone.
 */
export function KioskScreen({ token, data }: { token: string; data: PublicMenu }) {
  const t = useTranslations("kiosk");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const cur = data.outlet.currency;
  const [phase, setPhase] = useState<Phase>("start");
  const [takeaway, setTakeaway] = useState(false);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [picking, setPicking] = useState<PublicItem | null>(null);
  const [cat, setCat] = useState("all");
  const [name, setName] = useState("");
  const [orderNo, setOrderNo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [, startLang] = useTransition();
  const touched = useRef(0);

  const reset = useCallback(() => {
    setPhase("start");
    setCart([]);
    setPicking(null);
    setCat("all");
    setName("");
    setError(null);
    router.refresh(); // fresh menu (sold out, prices, hours) for the next customer
  }, [router]);

  // Idle: back to "Tap to order"; after an order, back automatically.
  useEffect(() => {
    if (phase === "start") return;
    touched.current = Date.now();
    const mark = () => {
      touched.current = Date.now();
    };
    window.addEventListener("pointerdown", mark);
    const id = setInterval(() => {
      if (Date.now() - touched.current > (phase === "done" ? DONE_MS : IDLE_MS)) reset();
    }, 2000);
    return () => {
      window.removeEventListener("pointerdown", mark);
      clearInterval(id);
    };
  }, [phase, reset]);

  // Keep the screen on while the kiosk page is open.
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
    const get = () => void nav.wakeLock?.request("screen").then((l) => (lock = l)).catch(() => {});
    get();
    const again = () => document.visibilityState === "visible" && get();
    document.addEventListener("visibilitychange", again);
    return () => {
      document.removeEventListener("visibilitychange", again);
      void lock?.release().catch(() => {});
    };
  }, []);

  const count = cart.reduce((s, l) => s + l.qty, 0);
  const total = cartTotal(data, cart);
  const logo = mediaUrl(data.outlet.logoPath);
  const cover = mediaUrl(data.outlet.coverPath);

  function order() {
    start(async () => {
      setError(null);
      const r = await placeKioskOrder(token, cart, name, takeaway);
      if (r.ok) {
        setOrderNo(r.orderNo);
        setPhase("done");
        setCart([]);
      } else if (r.error === "soldOut" || r.error === "changed") {
        const item = data.items.find((i) => i.id === r.itemId);
        setCart((c) => c.filter((l) => l.itemId !== r.itemId));
        setError(t(`errors.${r.error}`, { name: item ? pickLocalized(item, "name", locale) : "" }));
        router.refresh();
      } else setError(t(`errors.${r.error}`, { name: "" }));
    });
  }

  const langs =
    data.outlet.languages.locales.length > 1 ? (
      <div className="flex gap-1.5" role="group" aria-label={t("language")}>
        {data.outlet.languages.locales.map((l) => (
          <button
            key={l}
            className={`min-h-12 rounded-xl px-4 text-base font-bold ${phase === "start" ? (l === locale ? "bg-white text-[#1f1a17]" : "bg-black/40 text-white") : l === locale ? "bg-ink text-bg" : "bg-soft text-ink"}`}
            aria-pressed={l === locale}
            onClick={() => {
              const fd = new FormData();
              fd.set("locale", l);
              startLang(async () => {
                await setLocale(fd);
                router.refresh();
              });
            }}
          >
            {LOCALE_LABELS[l]}
          </button>
        ))}
      </div>
    ) : null;

  return (
    <div data-theme={data.outlet.theme} style={{ "--brand": data.outlet.brandColor } as CSSProperties} className="flex min-h-dvh flex-col bg-bg text-ink select-none" data-testid="kiosk">
      {phase === "start" ? (
        <button
          className="relative flex min-h-dvh grow flex-col items-center justify-center gap-6 bg-cover bg-center p-8 text-center text-white"
          style={{ backgroundImage: cover ? `linear-gradient(rgba(0,0,0,.45),rgba(0,0,0,.55)), url("${cover}")` : "linear-gradient(135deg, var(--brand), color-mix(in srgb, var(--brand) 55%, #000))" }}
          onClick={() => setPhase("mode")}
          data-testid="kiosk-start"
        >
          {logo ? (
            <span className="size-28 rounded-[28px] border-4 border-white bg-white bg-contain bg-center bg-no-repeat" style={{ backgroundImage: `url("${logo}")` }} aria-hidden />
          ) : null}
          <span className="text-4xl font-extrabold drop-shadow sm:text-5xl">{data.businessName}</span>
          <span className="rounded-full bg-white px-10 py-5 text-3xl font-extrabold text-[#1f1a17] shadow-lg">👆 {t("tapToOrder")}</span>
          <span className="text-lg opacity-90">{t("payAtCounter")}</span>
        </button>
      ) : null}
      {phase === "start" && langs ? <div className="absolute top-5 right-5">{langs}</div> : null}

      {phase === "mode" ? (
        <main className="flex grow flex-col items-center justify-center gap-8 p-8">
          <h1 className="text-center text-4xl font-extrabold">{t("whereEat")}</h1>
          <div className="grid w-full max-w-3xl gap-5 sm:grid-cols-2">
            {([false, true] as const).map((ta) => (
              <button
                key={String(ta)}
                className="card flex min-h-60 flex-col items-center justify-center gap-3 text-center hover:border-brand"
                onClick={() => {
                  setTakeaway(ta);
                  setPhase("menu");
                }}
                data-testid={ta ? "kiosk-takeaway" : "kiosk-dinein"}
              >
                <span className="text-7xl" aria-hidden>
                  {ta ? "🥡" : "🍽"}
                </span>
                <b className="text-3xl">{t(ta ? "takeaway" : "dineIn")}</b>
              </button>
            ))}
          </div>
          <button className="text-lg font-bold text-muted" onClick={reset}>
            ← {t("cancel")}
          </button>
        </main>
      ) : null}

      {phase === "menu" ? (
        <>
          <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-line bg-bg px-5 py-3">
            <button className="btn btn-sec min-h-12 text-base" onClick={reset}>
              ✕ {t("startOver")}
            </button>
            <b className="grow truncate text-xl">
              {data.businessName} · {t(takeaway ? "takeaway" : "dineIn")}
            </b>
            {langs}
          </header>
          <main className="mx-auto w-full max-w-5xl grow pb-32 text-lg">
            <MenuList data={data} onPick={setPicking} cat={cat} onCat={setCat} />
          <CustomerPopup
            outletId={data.outlet.id}
            popups={data.popups.list.filter((p) => p.places.includes("kiosk"))}
            today={data.popups.today} kiosk
            onItem={(id) => {
              const item = data.items.find((i) => i.id === id);
              if (item) setPicking(item);
            }}
            onCategory={(id) => {
              setCat(id);
              document.getElementById("menu-tabs")?.scrollIntoView({ behavior: "smooth" });
            }}
          />
          </main>
          {count ? (
            <div className="fixed bottom-4 left-1/2 z-20 w-[min(720px,calc(100%-32px))] -translate-x-1/2">
              <button className="btn min-h-16 w-full rounded-2xl text-2xl" onClick={() => setPhase("review")} data-testid="kiosk-review">
                {t("review", { count })} · {formatMoney(total, cur)}
              </button>
            </div>
          ) : null}
        </>
      ) : null}

      {phase === "review" ? (
        <main className="mx-auto flex w-full max-w-2xl grow flex-col gap-4 p-6 text-lg">
          <h1 className="text-3xl font-extrabold">{t("yourOrder")}</h1>
          <div className="card flex flex-col gap-3">
            <CartLines data={data} cart={cart} onChange={setCart} />
            <div className="flex justify-between text-2xl font-extrabold">
              <span>{t("total")}</span>
              <span className="tabular-nums">{formatMoney(total, cur)}</span>
            </div>
          </div>
          <label className="field text-lg">
            {t("yourName")}
            <input className="inp min-h-14 text-xl" value={name} maxLength={24} autoComplete="off" placeholder={t("namePh")} onChange={(e) => setName(e.target.value)} data-testid="kiosk-name" />
            <span className="text-sm font-normal">{t("nameHint")}</span>
          </label>
          {error ? (
            <p role="alert" className="m-0 font-semibold text-bad">
              {error}
            </p>
          ) : null}
          <div className="mt-auto grid gap-3 sm:grid-cols-[1fr_2fr]">
            <button className="btn btn-sec min-h-16 text-xl" onClick={() => setPhase("menu")}>
              ← {t("addMore")}
            </button>
            <button className="btn min-h-16 text-2xl" disabled={pending || !count} onClick={order} data-testid="kiosk-order">
              {pending ? t("sending") : t("placeOrder")}
            </button>
          </div>
          <p className="m-0 text-center text-base text-muted">{t("payAtCounter")}</p>
        </main>
      ) : null}

      {phase === "done" ? (
        <main className="flex grow flex-col items-center justify-center gap-5 p-8 text-center" data-testid="kiosk-done">
          <span className="text-6xl" aria-hidden>
            ✅
          </span>
          <h1 className="text-3xl font-extrabold">{t("thanks")}</h1>
          <p className="m-0 text-xl text-muted">{t("yourNumber")}</p>
          <b className="rounded-3xl bg-brand px-12 py-6 text-7xl font-extrabold text-white tabular-nums" data-testid="kiosk-number">
            {orderNo}
          </b>
          <p className="m-0 max-w-md text-2xl font-bold">{t("goPay")}</p>
          <p className="m-0 text-lg text-muted">{t("watchScreen")}</p>
          <button className="btn btn-sec mt-4 min-h-14 text-xl" onClick={reset}>
            {t("newOrder")}
          </button>
        </main>
      ) : null}

      {picking ? (
        <ItemPicker
          item={picking}
          currency={cur}
          onClose={() => setPicking(null)}
          onAdd={(line) => {
            setCart((c) => mergeCartLine(c, line));
            setPicking(null);
          }}
        />
      ) : null}
    </div>
  );
}
