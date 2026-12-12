import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ErrorScreen } from "@/components/ErrorScreen";

export default async function NotFound() {
  const t = await getTranslations("errorPage");
  return (
    <ErrorScreen icon="🔎" title={t("notFoundTitle")} body={t("notFoundBody")}>
      <Link href="/" className="btn">{t("home")}</Link>
    </ErrorScreen>
  );
}
