import { getTranslations } from "next-intl/server";
import { requireAdmin } from "@/modules/admin/access";
import { loadTeam } from "@/modules/admin/data";
import { TeamView } from "./TeamView";

/** AOMI crew list: the founder creates crew logins and decides what each may do. */
export default async function CrewTeam() {
  const admin = await requireAdmin("crew");
  const t = await getTranslations("admin.team");
  const team = await loadTeam();
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-extrabold">{t("title")}</h1>
      <TeamView team={team} me={admin.userId} now={new Date().toISOString()} />
    </div>
  );
}
