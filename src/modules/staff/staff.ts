/** Staff module (shared): who works at a business, with which role and outlets. */
import { z } from "zod";

/** Roles an owner can give. Ownership itself is not handed out here. */
export const STAFF_ROLES = ["manager", "cashier", "kitchen", "waiter"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const addStaffSchema = z.object({
  name: z.string().trim().min(1, "nameRequired").max(60, "nameRequired"),
  email: z.string().trim().toLowerCase().pipe(z.email("emailInvalid")),
  password: z.string().min(8, "weakPassword").max(200, "weakPassword"),
  role: z.enum(STAFF_ROLES),
  /** null = all outlets */
  outletIds: z.array(z.uuid()).min(1, "pickOutlet").max(100).nullable(),
});
export type AddStaffInput = z.input<typeof addStaffSchema>;

export const passwordSchema = z.string().min(8, "weakPassword").max(200, "weakPassword");

/**
 * Logins an owner creates are tagged with the business, so the owner may
 * reset or delete only those, never someone's own independent account.
 */
export const CREATED_BY_KEY = "aomi_created_by_business";
export function createdByBusiness(appMetadata: Record<string, unknown> | null | undefined, businessId: string): boolean {
  return !!appMetadata && appMetadata[CREATED_BY_KEY] === businessId;
}
