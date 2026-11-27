"use client";
import { useEffect, useId, type ReactNode } from "react";
import { useTranslations } from "next-intl";

/** Bottom sheet on phones, centred dialog on larger screens (prototype style). */
export function Sheet({
  title,
  onClose,
  children,
  footer,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const t = useTranslations("common");
  const id = useId();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-[200] flex items-end justify-center bg-[rgba(15,12,10,.5)] sm:items-center sm:p-3.5"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        className={`flex max-h-[92vh] w-full flex-col rounded-t-[22px] bg-card sm:rounded-[20px] ${wide ? "max-w-[860px]" : "max-w-[620px]"}`}
      >
        <div className="flex items-center gap-2.5 border-b border-line px-[18px] py-4">
          <h2 id={id} className="grow text-[17px] font-bold">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("close")}
            className="size-10 flex-none rounded-full bg-soft text-xl font-bold"
          >
            ×
          </button>
        </div>
        <div className="flex flex-col gap-3.5 overflow-auto p-[18px]">{children}</div>
        {footer ? <div className="flex gap-2.5 border-t border-line px-[18px] py-3.5">{footer}</div> : null}
      </div>
    </div>
  );
}

export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative h-7 w-12 flex-none rounded-full transition-colors disabled:opacity-45 ${on ? "bg-brand" : "bg-line"}`}
    >
      <span
        className={`absolute top-[3px] left-[3px] size-[22px] rounded-full bg-white shadow transition-transform ${on ? "translate-x-5" : ""}`}
      />
    </button>
  );
}
