import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadScreen, loadTickets } from "@/modules/kitchen/server";
import { KitchenBoard } from "./KitchenBoard";

export const metadata: Metadata = { title: "Kitchen · AOMI", robots: { index: false } };

export default async function KitchenPage({ params }: PageProps<"/k/[token]">) {
  const { token } = await params;
  const screen = await loadScreen(token);
  if (!screen) notFound();
  const tickets = await loadTickets(screen);
  return <KitchenBoard token={token} screen={screen} initial={tickets} />;
}
