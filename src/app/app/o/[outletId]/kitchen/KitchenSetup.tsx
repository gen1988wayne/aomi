"use client";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Sheet } from "@/components/Sheet";
import { playSound, SOUNDS, unlockAudio, type SoundId } from "@/modules/kitchen/sounds";
import { deleteScreen, saveScreen } from "./actions";

export type ScreenCard = {
  id: string;
  name: string;
  sound: SoundId;
  categoryIds: string[] | null;
  link: string;
  svg: string;
  lastSeenAt: string | null;
};

type Draft = { id: string | null; name: string; sound: SoundId; categoryIds: string[] | null };

export function KitchenSetup({
  outletId,
  screens,
  categories,
  canEdit,
}: {
  outletId: string;
  screens: ScreenCard[];
  categories: { id: string; name: string }[];
  canEdit: boolean;
}) {
  const t = useTranslations("kitchen");
  const tc = useTranslations("common");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const catName = (id: string) => categories.find((c) => c.id === id)?.name;
  // Categories no screen shows: their items would never reach the kitchen.
  const uncovered = screens.length && screens.every((s) => s.categoryIds) ? categories.filter((c) => !screens.some((s) => s.categoryIds!.includes(c.id))) : [];

  function save() {
    if (!draft) return;
    setError(null);
    start(async () => {
      const r = await saveScreen(outletId, draft.id, { name: draft.name, sound: draft.sound, categoryIds: draft.categoryIds });
      if (r.ok) setDraft(null);
      else setError(t(`errors.${r.error}`));
    });
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2.5">
        {canEdit ? (
          <button className="btn" onClick={() => setDraft({ id: null, name: screens.length ? t("defaultBarName") : t("defaultName"), sound: "bell", categoryIds: null })}>
            + {t("addScreen")}
          </button>
        ) : null}
      </div>
      {screens.length === 0 ? (
        <div className="card max-w-xl">
          <h2 className="mb-1 text-lg font-bold">{t("emptyTitle")}</h2>
          <p className="m-0 text-muted">{t("emptyBody")}</p>
        </div>
      ) : (
        <div className="grid gap-3.5 [grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr))]">
          {screens.map((s) => (
            <article key={s.id} className="card flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-bold">{s.name}</h2>
                <span className="text-xs text-muted">{s.lastSeenAt ? t("lastSeen", { time: new Date(s.lastSeenAt).toLocaleString() }) : t("notPaired")}</span>
              </div>
              <p className="m-0 text-sm text-muted">
                {s.categoryIds ? t("shows", { list: s.categoryIds.map(catName).filter(Boolean).join(", ") }) : t("showsAll")} · {t(`sound.${s.sound}`)}
              </p>
              <ol className="m-0 flex flex-col gap-0.5 pl-5 text-sm">
                <li>{t("step1")}</li>
                <li>{t("step2")}</li>
                <li>{t("step3")}</li>
              </ol>
              <div className="w-[150px] self-center rounded-xl bg-white p-2.5 leading-none [&_svg]:h-auto [&_svg]:w-full" role="img" aria-label={t("qrFor", { name: s.name })} dangerouslySetInnerHTML={{ __html: s.svg }} />
              <div className="flex flex-wrap justify-center gap-2">
                <a className="btn min-h-9 px-3 py-1.5 text-sm" href={s.link} target="_blank" rel="noreferrer">
                  {t("openHere")}
                </a>
                {canEdit ? (
                  <button className="btn btn-sec min-h-9 px-3 py-1.5 text-sm" onClick={() => setDraft({ id: s.id, name: s.name, sound: s.sound, categoryIds: s.categoryIds })}>
                    {t("edit")}
                  </button>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      )}
      {uncovered.length ? (
        <p role="alert" className="mt-4 mb-0 max-w-2xl rounded-xl border border-warn bg-[color-mix(in_srgb,var(--warn)_14%,transparent)] p-3 text-sm font-semibold">
          {t("uncovered", { list: uncovered.map((c) => c.name).join(", ") })}
        </p>
      ) : null}
      <div className="card mt-4 max-w-2xl">
        <h2 className="mb-1 text-[17px] font-bold">{t("howTitle")}</h2>
        <p className="m-0 text-muted">{t("howBody")}</p>
        {screens.length > 1 ? <p className="mt-2 mb-0 text-muted">{t("routingBody")}</p> : null}
      </div>

      {draft ? (
        <Sheet
          title={draft.id ? t("editScreen") : t("addScreen")}
          onClose={() => {
            setDraft(null);
            setConfirmDelete(false);
          }}
          footer={
            <>
              {draft.id ? (
                <button
                  className={`btn ${confirmDelete ? "bg-bad text-white" : "btn-sec text-bad"}`}
                  disabled={pending}
                  onClick={() =>
                    confirmDelete
                      ? start(async () => {
                          const r = await deleteScreen(outletId, draft.id!);
                          if (r.ok) setDraft(null);
                          else setError(t(`errors.${r.error}`));
                        })
                      : setConfirmDelete(true)
                  }
                >
                  {confirmDelete ? t("deleteConfirm") : t("delete")}
                </button>
              ) : null}
              <div className="grow" />
              <button className="btn btn-sec" onClick={() => setDraft(null)}>
                {tc("cancel")}
              </button>
              <button className="btn" disabled={pending || !draft.name.trim()} onClick={save}>
                {tc("save")}
              </button>
            </>
          }
        >
          <label className="field">
            {t("name")}
            <input className="inp" value={draft.name} maxLength={40} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </label>
          <div className="field">
            {t("alertSound")}
            <div className="flex flex-wrap gap-2">
              {SOUNDS.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={draft.sound === s}
                  onClick={() => {
                    unlockAudio();
                    playSound(s);
                    setDraft({ ...draft, sound: s });
                  }}
                  className={`min-h-11 rounded-[10px] border-2 px-3.5 font-bold ${draft.sound === s ? "border-brand text-brand" : "border-line text-ink"}`}
                >
                  ▶ {t(`sound.${s}`)}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            {t("showItems")}
            <label className="flex items-center gap-2 font-normal text-ink">
              <input type="radio" checked={draft.categoryIds === null} onChange={() => setDraft({ ...draft, categoryIds: null })} />
              {t("showsAll")}
            </label>
            <label className="flex items-center gap-2 font-normal text-ink">
              <input type="radio" checked={draft.categoryIds !== null} onChange={() => setDraft({ ...draft, categoryIds: [] })} />
              {t("onlySome")}
            </label>
            {draft.categoryIds !== null ? (
              <div className="ml-6 flex flex-wrap gap-x-4 gap-y-1">
                {categories.map((c) => (
                  <label key={c.id} className="flex items-center gap-1.5 font-normal text-ink">
                    <input
                      type="checkbox"
                      checked={draft.categoryIds!.includes(c.id)}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          categoryIds: e.target.checked ? [...draft.categoryIds!, c.id] : draft.categoryIds!.filter((x) => x !== c.id),
                        })
                      }
                    />
                    {c.name}
                  </label>
                ))}
              </div>
            ) : null}
          </div>
          {error ? <p role="alert" className="m-0 font-semibold text-bad">{error}</p> : null}
        </Sheet>
      ) : null}
    </>
  );
}
