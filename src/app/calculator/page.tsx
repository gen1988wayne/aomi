import { getTranslations } from "next-intl/server";
import { Calculator } from "./Calculator";

export async function generateMetadata() {
  const t = await getTranslations("calculator");
  return { title: `${t("title")} · AOMI` };
}

export default function CalculatorPage() {
  return <Calculator />;
}
