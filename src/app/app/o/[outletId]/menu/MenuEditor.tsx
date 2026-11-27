"use client";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState, useTransition } from "react";
import { Sheet, Switch } from "@/components/Sheet";
import { pickLocalized, type Locale } from "@/modules/i18n/config";
import { mediaUrl } from "@/modules/media/media";
import { formatMoney, type CurrencyCode } from "@/modules/money";
import type { Category, MenuItem } from "@/modules/menu/data";
import { loadSampleMenu, saveCategories, setSoldOut, type ActionResult } from "./actions";
import { ItemSheet } from "./ItemSheet";
import { BulkUploadSheet } from "./BulkUploadSheet";

type Props = {
  outletId: string;
  businessId: string;
  currency: CurrencyCode;
  categories: Category[];
  items: MenuItem[];
  canEdit: boolean;
  canSoldOut: boolean;
};

type Open = { kind: "item"; item: MenuItem | null } | { kind: "categories" } | { kind: "bulk" } | null;

export function MenuEditor({ outletId, businessId, currency, categories, items, canEdit, canSoldOut }: Props) {
  const t = useTranslations("menu");
  const locale = useLocale() as Locale;
  const [open, setOpen] = useState<Open>(null);
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);

  const report = (r: ActionResult, okText?: string) => {
    if (r.ok) setMessage(okText ? { text: okText } : null);
    else setMessage({ text: t(`errors.${r.error}` as "errors.saveFailed"), bad: true });
  };

  const sections = useMemo(() => {
    const out = categories.map((c) => ({ key: c.id, title: pickLocalized(c, "name", locale), items: items.filter((i) => i.categoryId === c.id) }));
    const loose = items.filter((i) => !i.categoryId || !categories.some((c) => c.id === i.categoryId));
    if (loose.length) out.push({ key: "none", title: t("uncategorized"), items: loose });
    return out.filter((s) => s.items.length);
  }, [categories, items, locale, t]);

  const actions = canEdit ? (
    <div className="mb-4 flex flex-wrap gap-2.5">
      <button className="btn btn-sec" onClick={() => setOpen({ kind: "categories" })}>
        {t("categories")}
      </button>
      <button className="btn btn-sec" onClick={() => setOpen({ kind: "bulk" })}>
        {t("bulkUpload")}
      </button>
      <button className="btn" onClick={() => setOpen({ kind: "item", item: null })}>
        + {t("addItem")}
      </button>
    </div>
  ) : null;

  return (
    <>
      {actions}
      {message ? (
        <p role="status" className={`mb-3 rounded-xl p-3 text-sm font-semibold ${message.bad ? "bg-soft text-bad" : "bg-soft"}`}>
          {message.text}
        </p>
      ) : null}

      {items.length === 0 ? (
        <div className="card flex max-w-[640px] flex-col items-start gap-3">
          <h2 className="text-lg font-bold">{t("emptyTitle")}</h2>
          <p className="m-0 text-muted">{t("emptyBody")}</p>
          {canEdit ? (
            <div className="flex flex-wrap gap-2.5">
              <button className="btn" onClick={() => setOpen({ kind: "item", item: null })}>
                + {t("addItem")}
              </button>
              <button className="btn btn-sec" onClick={() => setOpen({ kind: "bulk" })}>
                {t("bulkUpload")}
              </button>
              <button
                className="btn btn-sec border-0 bg-transparent text-brand"
                disabled={pending}
                onClick={() => start(async () => {
                  const r = await loadSampleMenu(outletId);
                  report(r, r.ok ? t("sampleAdded", { count: r.count ?? 0 }) : undefined);
                })}
              >
                {t("loadSample")}
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <>
          <div className="grid gap-3.5 [grid-template-columns:repeat(auto-fill,minmax(min(100%,440px),1fr))]">
            {sections.map((s) => (
              <section key={s.key} className="card">
                <div className="flex items-center justify-between">
                  <h2 className="text-[17px] font-bold">{s.title}</h2>
                  <span className="text-sm text-muted">{t("itemCount", { count: s.items.length })}</span>
                </div>
                {s.items.map((i) => (
                  <div key={i.id} className="grid grid-cols-[48px_minmax(0,1fr)_auto] items-center gap-3 border-t border-line py-2.5 sm:grid-cols-[56px_minmax(0,1fr)_auto_auto]">
                    <div
                      aria-hidden
                      className="size-12 rounded-[10px] bg-soft bg-cover bg-center sm:size-14"
                      style={i.photoPath ? { backgroundImage: `url("${mediaUrl(i.photoPath)}")` } : undefined}
                    />
                    <div>
                      <b>{pickLocalized(i, "name", locale)}</b>
                      {locale !== "zh" && i.name_zh ? <span className="text-muted"> {i.name_zh}</span> : null}
                      <div className="text-[13px] text-muted">
                        {i.optionGroups.length
                          ? i.optionGroups.map((g) => g.name + (g.required ? "*" : "")).join(" · ")
                          : t("noOptions")}
                      </div>
                    </div>
                    <div className="font-bold whitespace-nowrap tabular-nums">{formatMoney(i.price, currency)}</div>
                    <div className="col-span-2 col-start-2 flex items-center gap-2.5 sm:col-span-1 sm:col-start-auto">
                      <Switch
                        on={!i.soldOut}
                        label={t("available", { name: i.name })}
                        disabled={!canSoldOut || pending}
                        onChange={(v) => start(async () => report(await setSoldOut(outletId, i.id, !v)))}
                      />
                      {i.soldOut ? <span className="rounded-full bg-soft px-2.5 py-0.5 text-xs font-bold text-muted">{t("soldOut")}</span> : null}
                      {canEdit ? (
                        <button className="btn btn-sec min-h-9 px-3 py-1.5 text-sm" onClick={() => setOpen({ kind: "item", item: i })}>
                          {t("edit")}
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </section>
            ))}
          </div>
          <p className="text-[13px] text-muted">{t("soldOutHint")}</p>
        </>
      )}

      {open?.kind === "item" ? (
        <ItemSheet
          outletId={outletId}
          businessId={businessId}
          currency={currency}
          categories={categories}
          item={open.item}
          onClose={() => setOpen(null)}
          onSaved={(text) => {
            setOpen(null);
            setMessage({ text });
          }}
        />
      ) : null}
      {open?.kind === "categories" ? (
        <CategoriesSheet outletId={outletId} categories={categories} onClose={() => setOpen(null)} onDone={(r) => { report(r); if (r.ok) setOpen(null); }} />
      ) : null}
      {open?.kind === "bulk" ? (
        <BulkUploadSheet
          outletId={outletId}
          currency={currency}
          onClose={() => setOpen(null)}
          onImported={(count) => {
            setOpen(null);
            setMessage({ text: t("bulk.imported", { count }) });
          }}
        />
      ) : null}
    </>
  );
}

function CategoriesSheet({
  outletId,
  categories,
  onClose,
  onDone,
}: {
  outletId: string;
  categories: Category[];
  onClose: () => void;
  onDone: (r: ActionResult) => void;
}) {
  const t = useTranslations("menu");
  const tc = useTranslations("common");
  const [rows, setRows] = useState(categories.map((c) => ({ id: c.id as string | null, name: c.name, name_ms: c.name_ms, name_zh: c.name_zh })));
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const set = (i: number, k: "name" | "name_ms" | "name_zh", v: string) => setRows((r) => r.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const move = (i: number, d: number) =>
    setRows((r) => {
      const n = [...r];
      const j = i + d;
      if (j < 0 || j >= n.length) return r;
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });
  return (
    <Sheet
      title={t("categories")}
      onClose={onClose}
      footer={
        <>
          <div className="grow" />
          <button className="btn btn-sec" onClick={onClose}>
            {tc("cancel")}
          </button>
          <button
            className="btn"
            disabled={pending}
            onClick={() => {
              const clean = rows.filter((r) => r.name.trim());
              start(async () => {
                const r = await saveCategories(outletId, clean);
                if (!r.ok) setError(t(`errors.${r.error}` as "errors.saveFailed"));
                else onDone(r);
              });
            }}
          >
            {tc("save")}
          </button>
        </>
      }
    >
      <p className="m-0 text-sm text-muted">{t("categoriesHint")}</p>
      {rows.map((r, i) => (
        <div key={r.id ?? `new-${i}`} className="flex flex-col gap-2 rounded-xl border border-dashed border-line p-3">
          <div className="flex items-center gap-2">
            <input className="inp grow" aria-label={t("categoryName")} value={r.name} maxLength={60} onChange={(e) => set(i, "name", e.target.value)} />
            <button type="button" className="size-10 flex-none rounded-full bg-soft font-bold" aria-label={t("moveUp")} onClick={() => move(i, -1)}>
              ↑
            </button>
            <button type="button" className="size-10 flex-none rounded-full bg-soft font-bold" aria-label={t("moveDown")} onClick={() => move(i, 1)}>
              ↓
            </button>
            <button
              type="button"
              className="size-10 flex-none rounded-full bg-soft text-xl font-bold"
              aria-label={t("removeCategory")}
              onClick={() => setRows((x) => x.filter((_, j) => j !== i))}
            >
              ×
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <input className="inp" placeholder={t("nameMs")} aria-label={t("nameMs")} value={r.name_ms} maxLength={60} onChange={(e) => set(i, "name_ms", e.target.value)} />
            <input className="inp" placeholder={t("nameZh")} aria-label={t("nameZh")} value={r.name_zh} maxLength={60} onChange={(e) => set(i, "name_zh", e.target.value)} />
          </div>
        </div>
      ))}
      <button type="button" className="btn btn-sec self-start" onClick={() => setRows((r) => [...r, { id: null, name: "", name_ms: "", name_zh: "" }])}>
        + {t("addCategory")}
      </button>
      {error ? <p role="alert" className="m-0 font-semibold text-bad">{error}</p> : null}
    </Sheet>
  );
}
