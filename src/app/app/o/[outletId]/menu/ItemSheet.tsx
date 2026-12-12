"use client";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Sheet, Switch } from "@/components/Sheet";
import { CURRENCIES, toDecimalString, toMinor, type CurrencyCode } from "@/modules/money";
import { MAX_CHOICES, MAX_GROUPS, MAX_PICKS, menuItemInputSchema } from "@/modules/menu";
import type { Category, MenuItem } from "@/modules/menu/data";
import { MEDIA_BUCKET, mediaUrl, newMediaPath } from "@/modules/media/media";
import { resizeImage } from "@/modules/media/resize";
import { createClient } from "@/lib/supabase/client";
import { deleteItem, saveItem } from "./actions";
import { EMPTY_NAMES, NameFields, type NameDraft } from "@/components/NameFields";
import { TranslateButton } from "@/components/TranslateButton";
import { applyToItem, itemTexts } from "@/modules/ai/translate";

type ChoiceDraft = { name: string; price: string } & NameDraft;
type GroupDraft = { name: string; required: boolean; maxPicks: number; choices: ChoiceDraft[] } & NameDraft;

const emptyChoice = (): ChoiceDraft => ({ name: "", ...EMPTY_NAMES, price: "" });
/** Saved names → draft (older items have no Thai / Indonesian / Vietnamese yet). */
const namesOf = (x: Partial<NameDraft> | undefined): NameDraft => ({
  name_ms: x?.name_ms ?? "",
  name_zh: x?.name_zh ?? "",
  name_th: x?.name_th ?? "",
  name_id: x?.name_id ?? "",
  name_vi: x?.name_vi ?? "",
});
const trimNames = (x: NameDraft): NameDraft => ({
  name_ms: x.name_ms.trim(),
  name_zh: x.name_zh.trim(),
  name_th: x.name_th.trim(),
  name_id: x.name_id.trim(),
  name_vi: x.name_vi.trim(),
});

export function ItemSheet({
  outletId,
  businessId,
  currency,
  categories,
  item,
  aiOn = false,
  onClose,
  onSaved,
}: {
  outletId: string;
  businessId: string;
  currency: CurrencyCode;
  categories: Category[];
  item: MenuItem | null;
  /** AOMI AI is on: show ✨ Translate. */
  aiOn?: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const t = useTranslations("menu");
  const tc = useTranslations("common");
  const symbol = CURRENCIES[currency].symbol;
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showTr, setShowTr] = useState(false);
  const [f, setF] = useState({
    name: item?.name ?? "",
    ...namesOf(item ?? undefined),
    description: item?.description ?? "",
    price: item ? toDecimalString(item.price, currency) : "",
    categoryId: item ? item.categoryId : (categories[0]?.id ?? null),
    soldOut: item?.soldOut ?? false,
    photoPath: item?.photoPath ?? null,
  });
  const [uploading, setUploading] = useState(false);

  async function onPhoto(file: File | undefined) {
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const img = await resizeImage(file, 900);
      const path = newMediaPath(businessId, outletId, "item", img.ext);
      const { error: upErr } = await createClient().storage.from(MEDIA_BUCKET).upload(path, img.blob, { contentType: img.type, upsert: false });
      if (upErr) throw new Error("upload");
      setF((x) => ({ ...x, photoPath: path }));
    } catch (e) {
      setError(t((e as Error).message === "upload" ? "errors.photoUpload" : "errors.photoRead"));
    } finally {
      setUploading(false);
    }
  }
  const [groups, setGroups] = useState<GroupDraft[]>(
    (item?.optionGroups ?? []).map((g) => ({
      ...g,
      choices: g.choices.map((c) => ({ ...c, price: c.price ? toDecimalString(c.price, currency) : "" })),
    })),
  );

  const setG = (gi: number, patch: Partial<GroupDraft>) => setGroups((gs) => gs.map((g, i) => (i === gi ? { ...g, ...patch } : g)));
  const setC = (gi: number, ci: number, patch: Partial<ChoiceDraft>) =>
    setGroups((gs) => gs.map((g, i) => (i === gi ? { ...g, choices: g.choices.map((c, j) => (j === ci ? { ...c, ...patch } : c)) } : g)));

  function save() {
    setError(null);
    if (!f.name.trim()) return setError(t("errors.nameRequired"));
    let price: number;
    try {
      price = toMinor(f.price, currency);
      if (price < 0) throw new Error();
    } catch {
      return setError(t("errors.priceInvalid"));
    }
    const optionGroups = [];
    for (const g of groups) {
      const choices = g.choices.filter((c) => c.name.trim());
      if (!g.name.trim() && choices.length === 0) continue; // untouched empty group
      if (!g.name.trim() || choices.length === 0) return setError(t("errors.groupIncomplete"));
      const parsedChoices = [];
      for (const c of choices) {
        let p = 0;
        try {
          p = c.price.trim() ? toMinor(c.price, currency) : 0;
          if (p < 0) throw new Error();
        } catch {
          return setError(t("errors.priceInvalid"));
        }
        parsedChoices.push({ name: c.name.trim(), ...trimNames(c), price: p });
      }
      optionGroups.push({
        name: g.name.trim(),
        ...trimNames(g),
        required: g.required,
        maxPicks: Math.min(Math.max(1, Math.floor(g.maxPicks) || 1), parsedChoices.length, MAX_PICKS),
        choices: parsedChoices,
      });
    }
    const input = { ...f, name: f.name.trim(), price, optionGroups };
    const check = menuItemInputSchema.safeParse(input);
    if (!check.success) {
      return setError(check.error.issues[0].message === "duplicateChoice" ? t("errors.duplicateChoice") : t("errors.invalid"));
    }
    start(async () => {
      const r = await saveItem(outletId, item?.id ?? null, check.data);
      if (r.ok) onSaved(t("saved"));
      else setError(t(`errors.${r.error}` as "errors.saveFailed"));
    });
  }

  const tr = (base: string, values: NameDraft, set: (k: keyof NameDraft, v: string) => void) =>
    showTr ? <NameFields values={values} onChange={set} maxLength={80} base={base} labels={false} /> : null;

  return (
    <Sheet
      title={item ? t("editItem", { name: item.name }) : t("newItem")}
      onClose={onClose}
      footer={
        <>
          {item ? (
            confirmDelete ? (
              <button
                className="btn bg-bad text-white"
                disabled={pending}
                onClick={() => start(async () => {
                  const r = await deleteItem(outletId, item.id);
                  if (r.ok) onSaved(t("deleted"));
                  else setError(t(`errors.${r.error}` as "errors.saveFailed"));
                })}
              >
                {t("deleteConfirm")}
              </button>
            ) : (
              <button className="btn btn-sec text-bad" onClick={() => setConfirmDelete(true)}>
                {t("delete")}
              </button>
            )
          ) : null}
          <div className="grow" />
          <button className="btn btn-sec" onClick={onClose}>
            {tc("cancel")}
          </button>
          <button className="btn" onClick={save} disabled={pending || uploading}>
            {tc("save")}
          </button>
        </>
      }
    >
      <div className="flex items-start gap-3.5">
        <div className="flex flex-col items-center gap-1">
          <label
            className="grid size-24 cursor-pointer place-items-center rounded-xl bg-soft bg-cover bg-center text-center text-[13px] text-muted"
            style={f.photoPath ? { backgroundImage: `url("${mediaUrl(f.photoPath)}")` } : undefined}
            title={t("photo")}
          >
            {uploading ? t("uploading") : f.photoPath ? "" : `+ ${t("photo")}`}
            <input type="file" accept="image/*" hidden disabled={uploading} onChange={(e) => onPhoto(e.target.files?.[0])} />
          </label>
          {f.photoPath ? (
            <button type="button" className="text-xs font-bold text-muted" onClick={() => setF({ ...f, photoPath: null })}>
              {t("removePhoto")}
            </button>
          ) : null}
        </div>
        <label className="field grow">
          {t("nameEn")}
          <input className="inp" value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
        </label>
      </div>
      <NameFields values={f} onChange={(k, v) => setF({ ...f, [k]: v })} maxLength={80} />
      {aiOn ? (
        <TranslateButton
          outletId={outletId}
          texts={() => itemTexts("x", { ...f, optionGroups: groups })}
          onResult={(got) => {
            const { optionGroups, ...rest } = applyToItem("x", { ...f, optionGroups: groups }, got);
            setF(rest);
            setGroups(optionGroups);
            if (got.some((g) => g.key !== "x")) setShowTr(true);
          }}
        />
      ) : null}
      <div className="grid gap-2.5 sm:grid-cols-2">
        <label className="field">
          {t("price", { symbol })}
          <input className="inp" inputMode="decimal" value={f.price} placeholder="0.00" onChange={(e) => setF({ ...f, price: e.target.value })} />
        </label>
        <label className="field">
          {t("category")}
          <select className="inp" value={f.categoryId ?? ""} onChange={(e) => setF({ ...f, categoryId: e.target.value || null })}>
            <option value="">{t("uncategorized")}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="field">
        {t("description")}
        <textarea className="inp min-h-[76px]" value={f.description} maxLength={300} onChange={(e) => setF({ ...f, description: e.target.value })} />
      </label>
      <label className="flex items-center gap-2.5 text-sm font-bold">
        <Switch on={f.soldOut} onChange={(v) => setF({ ...f, soldOut: v })} label={t("soldOut")} />
        {t("soldOut")}
      </label>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[17px] font-bold">{t("options")}</h3>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-sm text-muted">
            <input type="checkbox" checked={showTr} onChange={(e) => setShowTr(e.target.checked)} />
            {t("translations")}
          </label>
          <button
            type="button"
            className="btn btn-sec min-h-9 px-3 py-1.5 text-sm"
            disabled={groups.length >= MAX_GROUPS}
            onClick={() => setGroups((g) => [...g, { name: "", ...EMPTY_NAMES, required: false, maxPicks: 1, choices: [emptyChoice()] }])}
          >
            + {t("addGroup")}
          </button>
        </div>
      </div>
      {groups.length === 0 ? <p className="m-0 text-sm text-muted">{t("optionsHint")}</p> : null}
      {groups.map((g, gi) => (
        <div key={gi} className="flex flex-col gap-2 rounded-xl border border-dashed border-line p-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              className="inp min-w-40 flex-1"
              value={g.name}
              placeholder={t("groupNamePh")}
              aria-label={t("groupName")}
              maxLength={80}
              onChange={(e) => setG(gi, { name: e.target.value })}
            />
            <label className="flex items-center gap-2 text-sm font-bold">
              <Switch on={g.required} onChange={(v) => setG(gi, { required: v })} label={t("required")} />
              {t("required")}
            </label>
            <label className="flex items-center gap-2 text-sm font-bold">
              {t("maxPicks")}
              <input
                className="inp w-[70px]"
                type="number"
                min={1}
                max={MAX_PICKS}
                value={g.maxPicks}
                onChange={(e) => setG(gi, { maxPicks: Number(e.target.value) })}
              />
            </label>
            <button type="button" className="text-sm font-bold text-bad" onClick={() => setGroups((gs) => gs.filter((_, i) => i !== gi))}>
              {t("deleteGroup")}
            </button>
          </div>
          {tr(g.name || t("groupName"), g, (k, v) => setG(gi, { [k]: v }))}
          {g.choices.map((c, ci) => (
            <div key={ci} className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <input
                  className="inp grow"
                  value={c.name}
                  placeholder={t("choiceNamePh")}
                  aria-label={t("choiceName")}
                  maxLength={80}
                  onChange={(e) => setC(gi, ci, { name: e.target.value })}
                />
                <input
                  className="inp w-[110px]"
                  inputMode="decimal"
                  value={c.price}
                  placeholder={`+ ${symbol}`}
                  aria-label={t("choicePrice", { symbol })}
                  onChange={(e) => setC(gi, ci, { price: e.target.value })}
                />
                <button
                  type="button"
                  className="size-10 flex-none rounded-full bg-soft text-xl font-bold"
                  aria-label={t("removeChoice")}
                  onClick={() => setG(gi, { choices: g.choices.filter((_, j) => j !== ci) })}
                >
                  ×
                </button>
              </div>
              {tr(c.name || t("choiceName"), c, (k, v) => setC(gi, ci, { [k]: v }))}
            </div>
          ))}
          <button
            type="button"
            className="self-start text-sm font-bold text-brand disabled:opacity-45"
            disabled={g.choices.length >= MAX_CHOICES}
            onClick={() => setG(gi, { choices: [...g.choices, emptyChoice()] })}
          >
            + {t("addChoice")}
          </button>
        </div>
      ))}
      {error ? (
        <p role="alert" className="m-0 font-semibold text-bad">
          {error}
        </p>
      ) : null}
    </Sheet>
  );
}
