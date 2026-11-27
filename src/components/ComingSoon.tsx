import { getTranslations } from "next-intl/server";
import { ScreenHead } from "./HelpButton";

export async function ComingSoon({ tab }: { tab: "cashier" | "tables" | "kitchen" | "reports" | "settings" }) {
  const t = await getTranslations("owner");
  return (
    <>
      <ScreenHead title={t(`tabs.${tab}`)} topic={tab} />
      <div className="card max-w-xl">
        <h2 className="mb-1 text-lg font-bold">{t("comingSoonTitle")}</h2>
        <p className="m-0 text-muted">{t("comingSoonBody")}</p>
      </div>
    </>
  );
}
