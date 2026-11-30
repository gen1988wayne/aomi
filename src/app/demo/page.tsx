import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { TopBar } from "@/components/TopBar";
import { isDemoEmail } from "@/modules/demo/account";
import { getCurrentUser } from "@/modules/tenancy/data";
import { DemoStart } from "./DemoStart";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("demo");
  return { title: `${t("title")} · AOMI Eats`, description: t("lead") };
}

export default async function DemoPage() {
  const t = await getTranslations("demo");
  const user = await getCurrentUser();
  const signedInElsewhere = !!user && !isDemoEmail(user.email);
  const tries = ["cashier", "qr", "kitchen", "members", "split", "reports"] as const;
  return (
    <>
      <TopBar />
      <main className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 py-8">
        <div>
          <h1 className="mb-2 text-3xl font-extrabold">{t("title")}</h1>
          <p className="m-0 text-lg text-muted">{t("lead")}</p>
        </div>
        <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2">
          {tries.map((k) => (
            <li key={k} className="card flex flex-col gap-0.5 p-3.5">
              <b>{t(`try.${k}.title`)}</b>
              <span className="text-sm text-muted">{t(`try.${k}.text`)}</span>
            </li>
          ))}
        </ul>
        <DemoStart signedInElsewhere={signedInElsewhere} />
        <p className="m-0 text-sm text-muted">{t("resetNote")}</p>
      </main>
    </>
  );
}
