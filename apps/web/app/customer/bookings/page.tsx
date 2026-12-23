import type { Metadata } from "next";
import { CustomerBookings } from "@/components/customer";

export const metadata: Metadata = { title: "My bookings" };
export default function Page() { return <CustomerBookings />; }
