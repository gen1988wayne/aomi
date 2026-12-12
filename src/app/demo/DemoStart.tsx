"use client";
import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { startDemo, type DemoState } from "./actions";

export function DemoStart({ signedInElsewhere }: { signedInElsewhere: boolean }) {
  const t = useTranslations("demo");
  const [state, action, pending] = useActionState<DemoState, FormData>(() => startDemo(), {});
  return (
    <form action={action} className="flex flex-col gap-2">
      {signedInElsewhere ? <p className="m-0 rounded-xl bg-[color-mix(in_srgb,var(--warn)_14%,transparent)] p-3 text-sm font-semibold">{t("signedInWarning")}</p> : null}
      <button className="btn min-h-14 w-full rounded-[14px] text-lg sm:w-fit sm:px-8" disabled={pending}>
        {pending ? t("opening") : t("open")}
      </button>
      {state.error ? (
        <p role="alert" className="m-0 font-semibold text-bad">
          {t(state.error === "tooMany" ? "tooMany" : state.error === "robot" ? "robot" : "failed")}
        </p>
      ) : null}
    </form>
  );
}
