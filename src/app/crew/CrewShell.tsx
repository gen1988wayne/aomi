import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";

/** Dark AOMI Crew frame for the login, password and two-step pages (clearly not the café login). */
export async function CrewShell({ children }: { children: ReactNode }) {
  const t = await getTranslations("crew");
  return (
    <main className="flex min-h-screen grow flex-col items-center justify-center gap-6 bg-[#16130f] px-4 py-10 text-[#f3eee9]" data-theme="dark">
      <div className="flex flex-col items-center gap-2 text-center">
        <i className="grid size-14 place-items-center rounded-2xl bg-[#e2582b] text-2xl font-extrabold not-italic text-white shadow-lg">A</i>
        <b className="text-2xl tracking-tight">{t("brand")}</b>
        <span className="text-sm text-white/60">{t("tagline")}</span>
      </div>
      <div className="flex w-full max-w-sm flex-col gap-4 rounded-3xl border border-white/10 bg-white/5 p-6">{children}</div>
      <span className="text-xs text-white/40">{t("staffOnly")}</span>
    </main>
  );
}
