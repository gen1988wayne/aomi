"use server";
import { z } from "zod";
import { moveTicketForScreen } from "@/modules/kitchen/server";

const statusSchema = z.enum(["new", "preparing", "ready", "served"]);

export async function moveTicket(token: string, orderId: string, status: string): Promise<boolean> {
  const s = statusSchema.safeParse(status);
  if (!s.success) return false;
  return moveTicketForScreen(token, orderId, s.data);
}
