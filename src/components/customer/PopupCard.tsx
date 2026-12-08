"use client";
import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useLocalStore } from "@/lib/local-store";
import { mediaUrl } from "@/modules/media/media";
import { pick, seenKey, shouldShow, type PublicPopup, type SeenLog } from "@/modules/popups/popups";

type CardPopup = Pick<PublicPopup, "title" | "body" | "button" | "imagePath" | "action">;

/** The pop-up itself: picture, title, text, one button and ✕. Also the owner's preview. */
export function PopupCard({ popup, locale, onButton, onClose, preview = false }: { popup: CardPopup; locale: string; onButton: () => void; onClose: () => void; preview?: boolean }) {
  const t = useTranslations("popups.customer");
  const id = useId();
  const img = mediaUrl(popup.imagePath);
  const title = pick(popup.title, locale);
  const body = pick(popup.body, locale);
  const button = pick(popup.button, locale) || t(`button.${popup.action}`);
  return (
    <div
      role={preview ? undefined : "dialog"}
      aria-modal={preview ? undefined : true}
      aria-labelledby={id}
      className="relative flex max-h-full w-full max-w-[380px] flex-col overflow-hidden rounded-[22px] bg-card text-ink shadow-[0_18px_50px_rgba(0,0,0,.35)]"
      data-testid={preview ? "popup-preview-card" : "customer-popup"}
    >
      <button
        className="absolute top-2.5 right-2.5 z-[1] grid size-9 place-items-center rounded-full bg-[rgba(0,0,0,.45)] text-lg font-bold text-white"
        aria-label={t("close")}
        onClick={onClose}
        data-testid="popup-close"
      >
        ✕
      </button>
      {img ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={img} alt="" className="max-h-[52vh] w-full flex-none object-cover" />
      ) : (
        <div className="h-3 flex-none bg-brand" />
      )}
      <div className="flex flex-col gap-2 overflow-y-auto p-5">
        <h2 id={id} className={`m-0 text-[22px] leading-tight font-extrabold ${img ? "" : "pr-9"}`}>
          {title}
        </h2>
        {body ? <p className="m-0 text-[15px] whitespace-pre-line text-muted">{body}</p> : null}
        <button className="btn mt-2 min-h-12 w-full text-[17px]" onClick={onButton} data-testid="popup-button">
          {button}
        </button>
      </div>
    </div>
  );
}

const NO_SEEN: SeenLog = {};
const noop = () => () => {};

/**
 * Shows the café's pop-up when a customer opens the page: the first one (in
 * the owner's order) this customer should see, at most one per visit.
 * kiosk = a shared tablet: show it to every new customer, nothing remembered.
 */
export function CustomerPopup({
  outletId,
  popups,
  today,
  kiosk = false,
  onItem,
  onCategory,
}: {
  outletId: string;
  popups: PublicPopup[];
  today: string;
  kiosk?: boolean;
  onItem: (itemId: string) => void;
  onCategory: (categoryId: string) => void;
}) {
  const locale = useLocale();
  const isClient = useSyncExternalStore(noop, () => true, () => false);
  const [seen, setSeen] = useLocalStore<SeenLog>(`aomi:popups:${outletId}`, NO_SEEN);
  // One per visit: once closed (and marked seen) nothing else pops up.
  const [done, setDone] = useState(false);
  const current = done || !isClient ? null : (popups.find((p) => kiosk || shouldShow(p, seen, today, false)) ?? null);

  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });
  if (!current) return null;

  function close() {
    if (!current) return;
    setDone(true);
    if (!kiosk) {
      // Keep the log small: only pop-ups that still exist.
      const keep = new Set(popups.map(seenKey));
      setSeen((s) => ({ ...Object.fromEntries(Object.entries(s).filter(([k]) => keep.has(k))), [seenKey(current)]: today }));
    }
  }
  function button() {
    if (!current) return;
    close();
    if (current.action === "item" && current.itemId) onItem(current.itemId);
    else if (current.action === "category" && current.categoryId) onCategory(current.categoryId);
    else if (current.action === "link" && current.linkUrl) window.open(current.linkUrl, "_blank", "noopener,noreferrer");
  }

  return (
    <div className="fixed inset-0 z-[150] grid place-items-center bg-[rgba(15,12,10,.6)] p-5" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <PopupCard popup={current} locale={locale} onButton={button} onClose={close} />
    </div>
  );
}
