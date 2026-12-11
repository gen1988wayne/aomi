"use client";
import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import type { TranslateText, Translated } from "@/modules/ai/translate";
import { translateNames } from "@/app/ai/translate-actions";

/** ✨ Fill the empty other-language names of an open form with AOMI AI. Nothing is saved until the owner taps Save. */
export function TranslateButton({ outletId, texts, onResult }: { outletId: string; texts: () => TranslateText[]; onResult: (items: Translated[]) => void }) {
  const t = useTranslations("menu.translate");
  const [pending, start] = useTransition();
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        className="btn btn-sec min-h-9 px-3 py-1.5 text-sm"
        disabled={pending}
        data-testid="translate-names"
        onClick={() =>
          start(async () => {
            setNote(null);
            const list = texts().filter((x) => x.en.trim());
            if (!list.length) return setNote({ text: t("errors.nothing"), bad: true });
            const r = await translateNames(outletId, list);
            if (!r.ok) return setNote({ text: t(`errors.${r.error}`), bad: true });
            onResult(r.items);
            setNote({ text: t("done", { count: r.count }) });
          })
        }
      >
        {pending ? t("working") : t("button")}
      </button>
      {note ? (
        <span role="status" className={`text-sm ${note.bad ? "font-semibold text-bad" : "text-muted"}`}>
          {note.text}
        </span>
      ) : null}
    </div>
  );
}
