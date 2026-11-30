// Plain module (not "use client") so server components can use the list.
export const OWNER_TABS = ["cashier", "menu", "tables", "kitchen", "members", "reports", "settings"] as const;
export type OwnerTab = (typeof OWNER_TABS)[number];
