import { getTranslations } from "next-intl/server";
import { requireAdmin } from "@/modules/admin/access";
import { loadTeam } from "@/modules/admin/data";
import { TeamView } from "./TeamView";

export default async function AdminTeam() {
  const admin = await requireAdmin("team");
  const t = await getTranslations("admin.team");
  const team = await loadTeam();
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-extrabold">{t("title")}</h1>
      <TeamView team={team} me={admin.userId} />
    </div>
  );
}
