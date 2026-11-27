/**
 * Staff roles and permissions, shared by every AOMI product.
 * Database policies enforce the same rules (see supabase/migrations).
 */
export const ROLES = ["owner", "manager", "cashier", "kitchen", "waiter"] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  "business.edit",
  "business.delete",
  "staff.manage",
  "outlet.create",
  "outlet.settings",
  "menu.edit",
  "orders.take",
  "orders.cancel",
  "payments.take",
  "payments.void",
  "kitchen.view",
  "reports.view",
  "billing.manage",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ALL = new Set<Permission>(PERMISSIONS);

const GRANTS: Record<Role, ReadonlySet<Permission>> = {
  owner: ALL,
  manager: new Set<Permission>([
    "outlet.create",
    "outlet.settings",
    "menu.edit",
    "orders.take",
    "orders.cancel",
    "payments.take",
    "payments.void",
    "kitchen.view",
    "reports.view",
  ]),
  // Cancels and voids by a cashier will need a manager PIN (phase 6).
  cashier: new Set<Permission>(["orders.take", "orders.cancel", "payments.take", "payments.void", "kitchen.view"]),
  kitchen: new Set<Permission>(["kitchen.view"]),
  waiter: new Set<Permission>(["orders.take", "kitchen.view"]),
};

export function can(role: Role, permission: Permission): boolean {
  return GRANTS[role].has(permission);
}

export function isRole(v: unknown): v is Role {
  return typeof v === "string" && (ROLES as readonly string[]).includes(v);
}
