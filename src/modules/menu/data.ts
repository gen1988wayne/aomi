import { createClient } from "@/lib/supabase/server";
import { optionGroupsSchema, type OptionGroup } from "./menu";

export type Category = { id: string; name: string; name_ms: string; name_zh: string; name_th: string; name_id: string; name_vi: string; sort: number };
export type MenuItem = {
  id: string;
  categoryId: string | null;
  name: string;
  name_ms: string;
  name_zh: string;
  name_th: string;
  name_id: string;
  name_vi: string;
  description: string;
  price: number;
  optionGroups: OptionGroup[];
  photoPath: string | null;
  soldOut: boolean;
  sort: number;
  /** Cashier only: price before a happy-hour discount (set while one applies). */
  basePrice?: number;
  /** Cashier only: outside its category's menu hours (staff can still sell it). */
  notNow?: boolean;
};

export async function loadMenu(outletId: string): Promise<{ categories: Category[]; items: MenuItem[] }> {
  const supabase = (await createClient())!;
  const [cats, items] = await Promise.all([
    supabase.from("menu_categories").select("id, name, name_ms, name_zh, name_th, name_id, name_vi, sort").eq("outlet_id", outletId).order("sort"),
    supabase
      .from("menu_items")
      .select("id, category_id, name, name_ms, name_zh, name_th, name_id, name_vi, description, price, option_groups, photo_path, sold_out, sort")
      .eq("outlet_id", outletId)
      .order("sort"),
  ]);
  if (cats.error) throw cats.error;
  if (items.error) throw items.error;
  return {
    categories: cats.data,
    items: items.data.map((r) => ({
      id: r.id,
      categoryId: r.category_id,
      name: r.name,
      name_ms: r.name_ms,
      name_zh: r.name_zh,
      name_th: r.name_th,
      name_id: r.name_id,
      name_vi: r.name_vi,
      description: r.description,
      price: r.price,
      optionGroups: optionGroupsSchema.catch([]).parse(r.option_groups),
      photoPath: r.photo_path,
      soldOut: r.sold_out,
      sort: r.sort,
    })),
  };
}
