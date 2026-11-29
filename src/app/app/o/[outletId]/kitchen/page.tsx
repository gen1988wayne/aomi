import QRCode from "qrcode";
import { getTranslations } from "next-intl/server";
import { ScreenHead } from "@/components/HelpButton";
import { createClient } from "@/lib/supabase/server";
import { siteOrigin } from "@/lib/site";
import { isSound } from "@/modules/kitchen/sound-ids";
import { getOutletContext } from "@/modules/tenancy/outlet";
import { can } from "@/modules/tenancy/roles";
import { KitchenSetup, type ScreenCard } from "./KitchenSetup";

export default async function KitchenTab({ params }: PageProps<"/app/o/[outletId]/kitchen">) {
  const { outletId } = await params;
  const ctx = await getOutletContext(outletId);
  const supabase = (await createClient())!;
  const [screens, cats] = await Promise.all([
    supabase.from("kitchen_screens").select("id, name, sound, category_ids, token, last_seen_at").eq("outlet_id", outletId).order("created_at"),
    supabase.from("menu_categories").select("id, name").eq("outlet_id", outletId).order("sort"),
  ]);
  if (screens.error) throw screens.error;
  const origin = await siteOrigin();
  const cards: ScreenCard[] = await Promise.all(
    screens.data.map(async (s) => {
      const link = `${origin}/k/${s.token}`;
      return {
        id: s.id,
        name: s.name,
        sound: isSound(s.sound) ? s.sound : "bell",
        categoryIds: s.category_ids,
        link,
        lastSeenAt: s.last_seen_at,
        svg: await QRCode.toString(link, { type: "svg", margin: 1, errorCorrectionLevel: "M" }),
      };
    }),
  );
  const t = await getTranslations("kitchen");
  return (
    <>
      <ScreenHead title={t("title")} topic="kitchen" outlet={outletId} />
      <KitchenSetup outletId={outletId} screens={cards} categories={cats.data ?? []} canEdit={can(ctx.role, "outlet.settings")} />
    </>
  );
}
