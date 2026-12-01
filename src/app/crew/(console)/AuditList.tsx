"use client";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import type { AuditRow } from "@/modules/admin/data";

const KNOWN = [
  "addon.set",
  "addon.off",
  "features.set",
  "business.suspend",
  "business.reactivate",
  "team.set",
  "team.remove",
  "plans.set",
  "team.reset2fa",
  "crew.login",
  "crew.create",
  "crew.update",
  "crew.disable",
  "crew.enable",
  "crew.resetPassword",
  "crew.reset2fa",
  "crew.remove",
  "crew.changePassword",
];

/** Admin actions, newest first. */
export function AuditList({
  rows,
  compact = false,
}: {
  rows: AuditRow[];
  compact?: boolean;
}) {
  const t = useTranslations("admin.audit");
  const f = useFormatter();
  if (!rows.length)
    return <p className="m-0 text-sm text-muted">{t("none")}</p>;
  return (
    <ul className="m-0 flex list-none flex-col p-0">
      {rows.map((r) => {
        const detail = Object.entries(r.detail)
          .filter(([, v]) => v !== null && v !== "" && v !== undefined)
          .map(([k, v]) => `${k}: ${String(v)}`)
          .join(" · ");
        return (
          <li
            key={r.id}
            className="flex flex-col gap-0.5 border-b border-line py-2 text-sm last:border-0"
            data-testid="audit-row"
          >
            <span>
              <b>
                {KNOWN.includes(r.action)
                  ? t(
                      `actions.${r.action.replace(".", "_")}` as "actions.addon_set",
                    )
                  : r.action}
              </b>
              {!compact && r.businessId ? (
                <>
                  {" · "}
                  <Link
                    className="font-semibold text-brand"
                    href={`/crew/businesses/${r.businessId}`}
                  >
                    {r.businessName ?? r.businessId}
                  </Link>
                </>
              ) : null}
            </span>
            {detail ? (
              <span className="text-[13px] break-words text-muted">
                {detail}
              </span>
            ) : null}
            <span className="text-xs text-muted">
              {r.adminEmail} ·{" "}
              {f.dateTime(new Date(r.createdAt), {
                dateStyle: "medium",
                timeStyle: "short",
              })}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
