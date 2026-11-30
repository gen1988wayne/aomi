import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadScannerPhone } from "@/modules/scanner/data";
import { ScannerPhoneView } from "./ScannerPhoneView";

export const metadata: Metadata = { title: "AOMI scanner", robots: { index: false } };

export default async function ScannerPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const phone = await loadScannerPhone(token);
  if (!phone) notFound();
  return <ScannerPhoneView token={token} phone={phone} />;
}
