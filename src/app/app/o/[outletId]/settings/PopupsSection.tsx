"use client";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition, type CSSProperties, type ReactNode } from "react";
import { Switch } from "@/components/Sheet";
import { PopupCard } from "@/components/customer/PopupCard";
import { createClient } from "@/lib/supabase/client";
import { LOCALE_LABELS, LOCALES, pickLocalized, type Locale } from "@/modules/i18n/config";
import { MEDIA_BUCKET, mediaUrl, newMediaPath } from "@/modules/media/media";
import { resizeImage } from "@/modules/media/resize";
import {
  ALL_DAYS,
  EMPTY_DRAFT,
  pick,
  POPUP_ACTIONS,
  POPUP_FREQUENCIES,
  POPUP_PLACES,
  POPUP_TEMPLATES,
  type Popup,
  type PopupDraft,
  type PopupTemplateId,
  type Texts,
} from "@/modules/popups/popups";
import { deletePopup, movePopup, savePopup, setPopupActive, type PopupResult } from "./popup-actions";

type Named = { id: string; name: string; name_ms: string; name_zh: string; name_th?: string; name_id?: string; name_vi?: string };
export type PopupItem = Named & { categoryId: string | null };
/** Template texts in all three languages (from the translation files). */
export type TemplateTexts = Record<PopupTemplateId, { title: Texts; body: Texts }>;

const LANGS = LOCALES;
const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

export function PopupsSection({
  outletId,
  businessId,
  brandColor,
  popups,
  running,
  today,
  items,
  categories,
  limit,
  templates,
  lock,
}: {
  outletId: string;
  businessId: string;
  brandColor: string;
  popups: Popup[];
  /** Ids showing to customers right now. */
  running: string[];
  today: string;
  items: PopupItem[];
  categories: Named[];
  /** Pop-ups that can be on at once (null = no limit). */
  limit: number | null;
  templates: TemplateTexts;
  lock: ReactNode;
}) {
  const t = useTranslations("popups");
  const router = useRouter();
  const [editing, setEditing] = useState<{ id: string | null; draft: PopupDraft; active: boolean } | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const onCount = popups.filter((p) => p.active).length;
  const full = limit !== null && onCount >= limit;

  const run = (f: () => Promise<PopupResult>, ok?: () => void) =>
    start(async () => {
      const r = await f();
      if (r.ok) {
        setMsg({ text: t("saved") });
        ok?.();
        router.refresh();
      } else setMsg({ text: t(`errors.${r.error}`, { n: limit ?? 0 }), bad: true });
    });

  function startFrom(tpl: PopupTemplateId | null) {
    setChoosing(false);
    setMsg(null);
    if (!tpl) return setEditing({ id: null, draft: EMPTY_DRAFT, active: !full });
    const def = POPUP_TEMPLATES.find((x) => x.id === tpl)!;
    const texts = templates[tpl];
    // Templates that open an item / category fall back to "just close" on an empty menu.
    const action = (def.action === "item" && !items.length) || (def.action === "category" && !categories.length) ? "close" : def.action;
    setEditing({
      id: null,
      active: !full,
      draft: {
        ...EMPTY_DRAFT,
        title: texts.title,
        body: texts.body,
        action,
        frequency: def.frequency,
        itemId: action === "item" ? items[0].id : null,
        categoryId: action === "category" ? categories[0].id : null,
      },
    });
  }

  if (editing) {
    return (
      <PopupEditor
        outletId={outletId}
        businessId={businessId}
        brandColor={brandColor}
        initial={editing}
        items={items}
        categories={categories}
        canTurnOn={!full || (editing.id !== null && !!popups.find((p) => p.id === editing.id)?.active)}
        limit={limit}
        onCancel={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          setMsg({ text: t("saved") });
          router.refresh();
        }}
      />
    );
  }

  const status = (p: Popup) => {
    if (!p.active) return { key: "off", cls: "bg-soft text-muted" };
    if (p.endsOn && p.endsOn < today) return { key: "ended", cls: "bg-soft text-muted" };
    if (running.includes(p.id)) return { key: "showing", cls: "bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] text-ok" };
    return { key: "waiting", cls: "bg-[color-mix(in_srgb,var(--warn)_18%,transparent)] text-warn" };
  };

  return (
    <div className="flex flex-col gap-3.5" data-testid="popups-section">
      <section className="card flex flex-col gap-2">
        <h2 className="text-lg font-bold">💬 {t("title")}</h2>
        <p className="m-0 text-sm text-muted">{t("intro")}</p>
        <p className="m-0 text-sm font-semibold" data-testid="popup-limit">
          {limit === null ? t("unlimited") : t("limit", { on: onCount, n: limit })}
        </p>
        {full && lock ? lock : null}
      </section>

      {msg ? (
        <p role={msg.bad ? "alert" : "status"} className={`m-0 rounded-xl bg-soft p-3 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`}>
          {msg.text}
        </p>
      ) : null}

      {popups.length === 0 && !choosing ? (
        <section className="card flex flex-col items-center gap-2 py-8 text-center">
          <span className="text-5xl" aria-hidden>
            💬
          </span>
          <b className="text-lg">{t("emptyTitle")}</b>
          <p className="m-0 max-w-sm text-sm text-muted">{t("emptyBody")}</p>
        </section>
      ) : null}

      {popups.map((p, i) => {
        const s = status(p);
        const img = mediaUrl(p.imagePath);
        return (
          <section key={p.id} className="card flex items-center gap-3" data-testid="popup-row">
            <div
              className="grid size-16 flex-none place-items-center rounded-xl bg-soft bg-cover bg-center text-2xl"
              style={img ? { backgroundImage: `url("${img}")` } : undefined}
              aria-hidden
            >
              {img ? "" : "💬"}
            </div>
            <div className="flex min-w-0 grow flex-col gap-0.5">
              <b className="truncate">{p.title.en}</b>
              <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
                <span className={`rounded-full px-2 py-0.5 font-bold ${s.cls}`} data-testid="popup-status">
                  {t(`status.${s.key}`)}
                </span>
                {p.places.map((pl) => t(`places.${pl}`)).join(" · ")} · {t(`frequency.${p.frequency}`)}
              </span>
            </div>
            <div className="flex flex-none flex-col gap-0.5">
              <button className="h-6 w-8 rounded text-sm text-muted disabled:opacity-30" disabled={i === 0 || pending} aria-label={t("moveUp")} onClick={() => run(() => movePopup(outletId, p.id, -1))}>
                ▲
              </button>
              <button
                className="h-6 w-8 rounded text-sm text-muted disabled:opacity-30"
                disabled={i === popups.length - 1 || pending}
                aria-label={t("moveDown")}
                onClick={() => run(() => movePopup(outletId, p.id, 1))}
              >
                ▼
              </button>
            </div>
            <Switch
              on={p.active}
              label={t("switch", { name: p.title.en })}
              disabled={pending || (!p.active && full)}
              onChange={(v) => run(() => setPopupActive(outletId, p.id, v))}
            />
            <div className="flex flex-none flex-col items-end gap-1">
              <button className="text-sm font-bold text-brand" onClick={() => setEditing({ id: p.id, draft: p, active: p.active })} data-testid="popup-edit">
                {t("edit")}
              </button>
              {confirmDelete === p.id ? (
                <button className="text-sm font-bold text-bad" disabled={pending} onClick={() => run(() => deletePopup(outletId, p.id), () => setConfirmDelete(null))} data-testid="popup-delete-yes">
                  {t("deleteSure")}
                </button>
              ) : (
                <button className="text-sm text-muted" onClick={() => setConfirmDelete(p.id)}>
                  {t("delete")}
                </button>
              )}
            </div>
          </section>
        );
      })}

      {choosing ? (
        <section className="card flex flex-col gap-3" data-testid="popup-templates">
          <h2 className="text-lg font-bold">{t("chooseTitle")}</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            <button className="flex items-start gap-3 rounded-xl border-2 border-line p-3 text-left hover:border-brand" onClick={() => startFrom(null)} data-testid="popup-tpl-blank">
              <span className="text-2xl">📝</span>
              <span className="flex flex-col">
                <b>{t("blank")}</b>
                <span className="text-sm text-muted">{t("blankHint")}</span>
              </span>
            </button>
            {POPUP_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                className="flex items-start gap-3 rounded-xl border-2 border-line p-3 text-left hover:border-brand"
                onClick={() => startFrom(tpl.id)}
                data-testid={`popup-tpl-${tpl.id}`}
              >
                <span className="text-2xl">{tpl.icon}</span>
                <span className="flex flex-col">
                  <b>{t(`templates.${tpl.id}.name`)}</b>
                  <span className="text-sm text-muted">{t(`templates.${tpl.id}.hint`)}</span>
                </span>
              </button>
            ))}
          </div>
          <button className="btn btn-sec self-start" onClick={() => setChoosing(false)}>
            {t("cancel")}
          </button>
        </section>
      ) : (
        <button className="btn self-start" onClick={() => setChoosing(true)} data-testid="popup-new">
          + {t("new")}
        </button>
      )}
    </div>
  );
}

function PopupEditor({
  outletId,
  businessId,
  brandColor,
  initial,
  items,
  categories,
  canTurnOn,
  limit,
  onCancel,
  onSaved,
}: {
  outletId: string;
  businessId: string;
  brandColor: string;
  initial: { id: string | null; draft: PopupDraft; active: boolean };
  items: PopupItem[];
  categories: Named[];
  canTurnOn: boolean;
  limit: number | null;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations("popups");
  const owner = useLocale() as Locale;
  const [d, setD] = useState<PopupDraft>(initial.draft);
  const [lang, setLang] = useState<(typeof LANGS)[number]>("en");
  const [previewLang, setPreviewLang] = useState<(typeof LANGS)[number]>(LANGS.includes(owner as "en") ? (owner as "en") : "en");
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const allDay = d.from === null;

  async function upload(file: File | undefined) {
    if (!file) return;
    setMsg(null);
    setUploading(true);
    try {
      const img = await resizeImage(file, 1080, 0.82);
      const path = newMediaPath(businessId, outletId, "popup", img.ext);
      const { error } = await createClient().storage.from(MEDIA_BUCKET).upload(path, img.blob, { contentType: img.type });
      if (error) throw new Error("upload");
      setD((x) => ({ ...x, imagePath: path }));
    } catch (e) {
      setMsg(t((e as Error).message === "upload" ? "errors.upload" : "errors.read"));
    } finally {
      setUploading(false);
    }
  }

  function save(active: boolean) {
    setMsg(null);
    if (!d.title.en.trim()) return setMsg(t("errors.title"));
    if (d.action === "link" && !d.linkUrl?.trim()) return setMsg(t("errors.link"));
    start(async () => {
      const r = await savePopup(outletId, initial.id, d, active);
      if (r.ok) onSaved();
      else setMsg(t(`errors.${r.error}`, { n: limit ?? 0 }));
    });
  }

  const setText = (k: "title" | "body" | "button", v: string) => setD((x) => ({ ...x, [k]: { ...x[k], [lang]: v } }));
  const toggle = <T,>(list: readonly T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const img = mediaUrl(d.imagePath);
  const nameOf = (x: Named) => pickLocalized(x, "name", owner);
  const preview = { ...d, title: { ...d.title, en: d.title.en || t("previewTitle") } };

  const chip = (on: boolean) => `min-h-10 rounded-full border px-3.5 py-1.5 text-sm font-bold ${on ? "border-brand bg-brand text-brand-ink" : "border-line bg-card"}`;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]" data-testid="popup-editor">
      <div className="flex flex-col gap-3.5">
        <section className="card flex flex-col gap-3">
          <h2 className="text-lg font-bold">🖼 {t("picture")}</h2>
          <p className="m-0 text-sm text-muted">{t("pictureHint")}</p>
          {img ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={img} alt="" className="max-h-56 w-full rounded-xl object-cover" />
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <label className="btn btn-sec cursor-pointer">
              {uploading ? t("uploading") : img ? t("changePicture") : t("addPicture")}
              <input type="file" accept="image/*" hidden disabled={uploading} onChange={(e) => upload(e.target.files?.[0])} data-testid="popup-image" />
            </label>
            {img ? (
              <button className="text-sm font-bold text-muted" onClick={() => setD({ ...d, imagePath: null })}>
                {t("removePicture")}
              </button>
            ) : null}
          </div>
        </section>

        <section className="card flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold">✍️ {t("words")}</h2>
            <div role="tablist" aria-label={t("wordsLang")} className="flex flex-wrap gap-1 rounded-xl bg-soft p-1">
              {LANGS.map((l) => (
                <button
                  key={l}
                  role="tab"
                  aria-selected={lang === l}
                  className={`min-h-9 rounded-[9px] px-3 text-sm font-bold ${lang === l ? "bg-card shadow" : "text-muted"}`}
                  onClick={() => {
                    setLang(l);
                    setPreviewLang(l);
                  }}
                  data-testid={`popup-lang-${l}`}
                >
                  {LOCALE_LABELS[l]}
                  {l !== "en" && !d.title[l] ? " ·" : ""}
                </button>
              ))}
            </div>
          </div>
          {lang !== "en" ? <p className="m-0 text-xs text-muted">{t("fallback")}</p> : null}
          <label className="field">
            {t("titleLabel")}
            <input className="inp" value={d.title[lang] ?? ""} maxLength={60} placeholder={lang !== "en" ? d.title.en : t("titlePlaceholder")} onChange={(e) => setText("title", e.target.value)} data-testid="popup-title" />
          </label>
          <label className="field">
            {t("bodyLabel")}
            <textarea className="inp min-h-[84px]" value={d.body[lang] ?? ""} maxLength={300} placeholder={lang !== "en" ? d.body.en : ""} onChange={(e) => setText("body", e.target.value)} data-testid="popup-body" />
          </label>
        </section>

        <section className="card flex flex-col gap-3">
          <h2 className="text-lg font-bold">👆 {t("buttonTitle")}</h2>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("buttonTitle")}>
            {POPUP_ACTIONS.map((a) => (
              <button
                key={a}
                role="radio"
                aria-checked={d.action === a}
                className={chip(d.action === a)}
                disabled={(a === "item" && !items.length) || (a === "category" && !categories.length)}
                onClick={() =>
                  setD({
                    ...d,
                    action: a,
                    itemId: a === "item" ? (d.itemId ?? items[0]?.id ?? null) : d.itemId,
                    categoryId: a === "category" ? (d.categoryId ?? categories[0]?.id ?? null) : d.categoryId,
                  })
                }
                data-testid={`popup-action-${a}`}
              >
                {t(`actions.${a}`)}
              </button>
            ))}
          </div>
          {d.action === "item" ? (
            <label className="field">
              {t("whichItem")}
              <select className="inp" value={d.itemId ?? ""} onChange={(e) => setD({ ...d, itemId: e.target.value })} data-testid="popup-item">
                {items.map((i) => (
                  <option key={i.id} value={i.id}>
                    {nameOf(i)}
                  </option>
                ))}
              </select>
              <span className="text-xs font-normal">{t("itemHint")}</span>
            </label>
          ) : null}
          {d.action === "category" ? (
            <label className="field">
              {t("whichCategory")}
              <select className="inp" value={d.categoryId ?? ""} onChange={(e) => setD({ ...d, categoryId: e.target.value })} data-testid="popup-category">
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {nameOf(c)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {d.action === "link" ? (
            <label className="field">
              {t("linkLabel")}
              <input className="inp" inputMode="url" value={d.linkUrl ?? ""} maxLength={300} placeholder="instagram.com/yourcafe" onChange={(e) => setD({ ...d, linkUrl: e.target.value })} data-testid="popup-link" />
            </label>
          ) : null}
          <label className="field">
            {t("buttonText", { lang: t(`lang.${lang}`) })}
            <input
              className="inp"
              value={d.button[lang] ?? ""}
              maxLength={30}
              placeholder={t(`customer.button.${d.action}`)}
              onChange={(e) => setText("button", e.target.value)}
              data-testid="popup-button-text"
            />
          </label>
        </section>

        <section className="card flex flex-col gap-3">
          <h2 className="text-lg font-bold">📍 {t("whereTitle")}</h2>
          <div className="flex flex-wrap gap-2">
            {POPUP_PLACES.map((pl) => (
              <button
                key={pl}
                aria-pressed={d.places.includes(pl)}
                className={chip(d.places.includes(pl))}
                onClick={() => {
                  const next = toggle(d.places, pl);
                  if (next.length) setD({ ...d, places: next });
                }}
                data-testid={`popup-place-${pl}`}
              >
                {t(`places.${pl}`)}
              </button>
            ))}
          </div>
          <h2 className="mt-1 text-lg font-bold">🔁 {t("howOften")}</h2>
          <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label={t("howOften")}>
            {POPUP_FREQUENCIES.map((f) => (
              <button
                key={f}
                role="radio"
                aria-checked={d.frequency === f}
                className={`flex flex-col rounded-xl border-2 p-2.5 text-left ${d.frequency === f ? "border-brand" : "border-line"}`}
                onClick={() => setD({ ...d, frequency: f })}
                data-testid={`popup-freq-${f}`}
              >
                <b className="text-sm">{t(`frequency.${f}`)}</b>
                <span className="text-xs text-muted">{t(`frequencyHint.${f}`)}</span>
              </button>
            ))}
          </div>
          <p className="m-0 text-xs text-muted">{t("kioskNote")}</p>
        </section>

        <section className="card flex flex-col gap-3">
          <h2 className="text-lg font-bold">📅 {t("whenTitle")}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="field">
              {t("startsOn")}
              <input type="date" className="inp" value={d.startsOn ?? ""} onChange={(e) => setD({ ...d, startsOn: e.target.value || null })} data-testid="popup-starts" />
            </label>
            <label className="field">
              {t("endsOn")}
              <input type="date" className="inp" value={d.endsOn ?? ""} min={d.startsOn ?? undefined} onChange={(e) => setD({ ...d, endsOn: e.target.value || null })} data-testid="popup-ends" />
            </label>
          </div>
          <p className="m-0 text-xs text-muted">{t("datesHint")}</p>
          <div className="flex flex-wrap gap-1.5" aria-label={t("days")}>
            {ALL_DAYS.map((n) => (
              <button
                key={n}
                aria-pressed={d.days.includes(n)}
                className={`${chip(d.days.includes(n))} min-w-12`}
                onClick={() => {
                  const next = toggle(d.days, n);
                  if (next.length) setD({ ...d, days: next.sort() });
                }}
              >
                {t(`day.${DAY_KEYS[n]}`)}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-3 font-semibold">
            <Switch on={allDay} label={t("allDay")} onChange={(v) => setD({ ...d, from: v ? null : "15:00", to: v ? null : "17:00" })} />
            {t("allDay")}
          </label>
          {!allDay ? (
            <div className="grid grid-cols-2 gap-3">
              <label className="field">
                {t("from")}
                <input type="time" className="inp" value={d.from ?? ""} onChange={(e) => setD({ ...d, from: e.target.value || "00:00" })} data-testid="popup-from" />
              </label>
              <label className="field">
                {t("to")}
                <input type="time" className="inp" value={d.to ?? ""} onChange={(e) => setD({ ...d, to: e.target.value || "23:59" })} data-testid="popup-to" />
              </label>
            </div>
          ) : null}
        </section>

        {msg ? (
          <p role="alert" className="m-0 rounded-xl bg-soft p-3 text-sm font-semibold text-bad">
            {msg}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {canTurnOn ? (
            <button className="btn" disabled={pending || uploading} onClick={() => save(true)} data-testid="popup-save-on">
              {pending ? t("saving") : initial.id && initial.active ? t("save") : t("saveOn")}
            </button>
          ) : null}
          <button className={canTurnOn ? "btn btn-sec" : "btn"} disabled={pending || uploading} onClick={() => save(false)} data-testid="popup-save-off">
            {initial.id && !initial.active ? t("save") : t("saveOff")}
          </button>
          <button className="btn btn-sec" disabled={pending} onClick={onCancel}>
            {t("cancel")}
          </button>
        </div>
        {!canTurnOn ? <p className="m-0 text-sm text-muted">{t("limitReached", { n: limit ?? 0 })}</p> : null}
      </div>

      <aside className="flex flex-col items-center gap-2 lg:sticky lg:top-4 lg:self-start">
        <b className="text-sm text-muted">{t("preview")}</b>
        <div className="flex flex-wrap justify-center gap-1 rounded-xl bg-soft p-1">
          {LANGS.map((l) => (
            <button key={l} className={`min-h-8 rounded-[9px] px-2.5 text-xs font-bold ${previewLang === l ? "bg-card shadow" : "text-muted"}`} onClick={() => setPreviewLang(l)}>
              {LOCALE_LABELS[l]}
            </button>
          ))}
        </div>
        <div
          className="relative flex h-[600px] w-[300px] flex-col overflow-hidden rounded-[38px] border-[10px] border-[#1f1a17] bg-bg shadow-xl"
          style={{ "--brand": brandColor } as CSSProperties}
          data-testid="popup-preview"
        >
          <div className="flex flex-col gap-2 p-3 opacity-60" aria-hidden>
            <div className="h-20 rounded-xl" style={{ background: brandColor }} />
            {[0, 1, 2, 3, 4].map((n) => (
              <div key={n} className="flex gap-2">
                <div className="size-12 rounded-lg bg-soft" />
                <div className="flex grow flex-col gap-1.5 pt-1">
                  <div className="h-3 w-3/4 rounded bg-soft" />
                  <div className="h-3 w-1/3 rounded bg-soft" />
                </div>
              </div>
            ))}
          </div>
          <div className="absolute inset-0 grid place-items-center bg-[rgba(15,12,10,.6)] p-4 [&_img]:max-h-[240px]">
            <PopupCard popup={preview} locale={previewLang} onButton={() => {}} onClose={() => {}} preview />
          </div>
        </div>
        <p className="m-0 max-w-[300px] text-center text-xs text-muted">{t("previewHint", { button: pick(d.button, previewLang) || t(`customer.button.${d.action}`) })}</p>
      </aside>
    </div>
  );
}
