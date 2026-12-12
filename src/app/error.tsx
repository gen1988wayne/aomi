"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { ErrorScreen } from "@/components/ErrorScreen";

/** Any screen that crashes shows this instead of Next's blank error page. */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations("errorPage");
  useEffect(() => { console.error(error); }, [error]);
  const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;
  return (
    <ErrorScreen icon="⚠️" title={t("errorTitle")} body={t("errorBody")}>
      <button type="button" className="btn" onClick={() => retry()}>{t("retry")}</button>
      <Link href="/" className="btn-sec">{t("home")}</Link>
      {digest && <p className="w-full pt-2 text-xs text-muted">{t("code", { code: digest })}</p>}
    </ErrorScreen>
  );
}
