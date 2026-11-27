import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { loadPublicTable } from "@/modules/ordering/public";
import { CustomerMenu } from "./CustomerMenu";

export async function generateMetadata({ params }: PageProps<"/t/[token]">): Promise<Metadata> {
  const pub = await loadPublicTable((await params).token);
  return { title: pub ? pub.businessName : "AOMI Eats", robots: { index: false } };
}

export default async function TablePage({ params }: PageProps<"/t/[token]">) {
  const { token } = await params;
  const pub = await loadPublicTable(token);
  if (!pub) notFound();
  return <CustomerMenu token={token} data={pub} />;
}
