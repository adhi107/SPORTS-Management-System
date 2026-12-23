import type { Metadata } from "next";
import { CustomerBookingDetail } from "@/components/customer";

export const metadata: Metadata = { title: "Booking details" };
export default async function Page({ params }: { params: Promise<{ tenant: string; booking: string }> }) {
  const { tenant, booking } = await params;
  return <CustomerBookingDetail tenant={tenant} id={booking} />;
}
