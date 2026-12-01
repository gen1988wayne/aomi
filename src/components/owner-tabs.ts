// Plain module (not "use client") so server components can use the list.
import { can, type Role } from "@/modules/tenancy/roles";

export const OWNER_TABS = ["cashier", "menu", "tables", "kitchen", "members", "reports", "settings"] as const;
export type OwnerTab = (typeof OWNER_TABS)[number];

/** The screens a role may open (outlet tabs and the dashboard tiles). */
export function tabsFor(role: Role): OwnerTab[] {
  return OWNER_TABS.filter((k) =>
    k === "kitchen"
      ? can(role, "kitchen.view")
      : k === "cashier"
        ? can(role, "orders.take")
        : k === "reports"
          ? can(role, "reports.view")
          : k === "settings" || k === "members"
            ? can(role, "outlet.settings")
            : can(role, "menu.edit") || k === "menu",
  );
}
