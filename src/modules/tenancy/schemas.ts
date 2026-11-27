import { z } from "zod";
import { CURRENCY_CODES } from "@/modules/money";
import { LOCALES } from "@/modules/i18n/config";

/** Input for creating a business. Error messages are translation keys. */
export const createBusinessSchema = z.object({
  name: z.string().trim().min(1, "nameRequired").max(80, "nameRequired"),
  outletName: z.string().trim().max(80, "outletTooLong").default(""),
  currency: z.enum(CURRENCY_CODES as [string, ...string[]]).default("MYR"),
  locale: z.enum(LOCALES).default("en"),
});
export type CreateBusinessInput = z.infer<typeof createBusinessSchema>;

export const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("emailInvalid")),
  password: z.string().min(8, "weakPassword").max(200, "weakPassword"),
});
