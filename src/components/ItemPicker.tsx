"use client";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Sheet } from "@/components/Sheet";
import { pickLocalized, type Locale } from "@/modules/i18n/config";
import { mediaUrl } from "@/modules/media/media";
import { priceSelection, toggleChoice, type OptionGroup, type Selection } from "@/modules/menu/menu";
import { formatMoney, type CurrencyCode } from "@/modules/money";
import { MAX_QTY, type CartLine } from "@/modules/ordering/ordering";

/** What the picker needs from a menu item (customer page and cashier). */
export type PickableItem = {
  id: string;
  name: string;
  name_ms: string;
  name_zh: string;
  name_th: string;
  name_id: string;
  name_vi: string;
  description: string;
  price: number;
  photoPath: string | null;
  optionGroups: OptionGroup[];
};

export function Qty({ value, onChange, min = 0 }: { value: number; onChange: (v: number) => void; min?: number }) {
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

/** Option picker sheet: required groups, max picks, note, quantity. */
export function ItemPicker({
  item,
  currency,
  onClose,
  onAdd,
}: {
  item: PickableItem;
  currency: CurrencyCode;
  onClose: () => void;
  onAdd: (line: CartLine) => void;
}) {
  const t = useTranslations("customer");
  const locale = useLocale() as Locale;
  // Required single-choice groups start on their first choice when it costs nothing extra
  // (e.g. Regular, Hot), so most items are one tap. Paid choices are never picked for the customer.
  const [sel, setSel] = useState<Selection>(() =>
    item.optionGroups.map((g) => (g.required && g.maxPicks === 1 && g.choices[0]?.price === 0 ? [0] : [])),
  );
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState("");
  const [missing, setMissing] = useState<number | null>(null);
  const priced = priceSelection(item.price, item.optionGroups, sel);
  const unit = item.price + item.optionGroups.reduce((s, g, gi) => s + (sel[gi] ?? []).reduce((a, ci) => a + g.choices[ci].price, 0), 0);
  const photo = mediaUrl(item.photoPath);

  function add() {
    if (!priced.ok) {
      const gi = priced.issues[0].group;
      setMissing(gi);
      // The group may be further down the sheet: bring it into view so the message is seen.
      document.getElementById(`opt-group-${gi}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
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
        <div key={gi} id={`opt-group-${gi}`} className="flex flex-col gap-2" role={g.maxPicks > 1 ? "group" : "radiogroup"} aria-label={pickLocalized(g, "name", locale)}>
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
