"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { formatMoney, lineTotal, subtotalOf, type Minor } from "@/modules/money";

/** Price per item in sen (RM 1.70 = 170). */
const ITEMS = [
  { id: "bread", unitPrice: 170 },
  { id: "egg", unitPrice: 140 },
] as const;

type ItemId = (typeof ITEMS)[number]["id"];

export function Calculator() {
  const t = useTranslations("calculator");
  const [qty, setQty] = useState<Record<ItemId, number>>({ bread: 0, egg: 0 });
  const [total, setTotal] = useState<Minor | null>(null);

  const change = (id: ItemId, delta: number) => {
    setQty((q) => ({ ...q, [id]: Math.max(0, q[id] + delta) }));
    setTotal(null);
  };

  const lines = ITEMS.filter((i) => qty[i.id] > 0).map((i) => ({
    ...i,
    qty: qty[i.id],
    amount: lineTotal({ unitPrice: i.unitPrice, qty: qty[i.id] }),
  }));

  return (
    <main className="mx-auto w-full max-w-sm p-6">
      <h1 className="mb-4 text-2xl font-bold">{t("title")}</h1>

      <ul className="space-y-3">
        {ITEMS.map((i) => (
          <li key={i.id} className="flex items-center justify-between rounded-lg border p-3">
            <div>
              <div className="font-semibold">{t(`items.${i.id}`)}</div>
              <div className="text-sm text-gray-500">{t("each", { price: formatMoney(i.unitPrice, "MYR") })}</div>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label={t("less")}
                onClick={() => change(i.id, -1)}
                className="h-9 w-9 rounded-full border text-lg"
              >
                −
              </button>
              <span className="w-6 text-center text-lg tabular-nums">{qty[i.id]}</span>
              <button
                type="button"
                aria-label={t("more")}
                onClick={() => change(i.id, 1)}
                className="h-9 w-9 rounded-full border text-lg"
              >
                +
              </button>
            </div>
          </li>
        ))}
      </ul>

      <button
        type="button"
        onClick={() => setTotal(subtotalOf(lines))}
        className="mt-6 w-full rounded-lg bg-[#e2582b] py-3 text-lg font-semibold text-white"
      >
        {t("calculate")}
      </button>

      {total !== null && (
        <div className="mt-6 rounded-lg bg-gray-50 p-4" aria-live="polite">
          {lines.length === 0 ? (
            <p className="text-gray-500">{t("empty")}</p>
          ) : (
            <>
              {lines.map((l) => (
                <div key={l.id} className="flex justify-between">
                  <span>
                    {l.qty} × {t(`items.${l.id}`)}
                  </span>
                  <span className="tabular-nums">{formatMoney(l.amount, "MYR")}</span>
                </div>
              ))}
              <p className="mt-2 text-sm text-gray-500">
                {lines.map((l) => formatMoney(l.amount, "MYR")).join(" + ")} = {formatMoney(total, "MYR")}
              </p>
              <div className="mt-2 flex justify-between border-t pt-2 text-xl font-bold">
                <span>{t("total")}</span>
                <span className="tabular-nums">{formatMoney(total, "MYR")}</span>
              </div>
            </>
          )}
        </div>
      )}
    </main>
  );
}
