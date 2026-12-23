import type { Metadata } from "next";
import { AdminWorkspace } from "@/components/admin";

export const metadata: Metadata = { title: "Booking details" };
export default async function Page({ params }: { params: Promise<{ tenant: string; booking: string }> }) {
  const { tenant, booking } = await params;
  return <AdminWorkspace section="bookings" organization={tenant} booking={booking} />;
}
