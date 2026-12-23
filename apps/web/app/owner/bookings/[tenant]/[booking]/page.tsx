import type { Metadata } from "next";
import { OwnerWorkspace } from "@/components/owner";

export const metadata: Metadata = { title: "Booking details" };
export default async function Page({ params }: { params: Promise<{ tenant: string; booking: string }> }) {
  const { tenant, booking } = await params;
  return <OwnerWorkspace section="bookings" record={{ tenant, booking }} />;
}
