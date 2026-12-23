import type { Metadata } from "next";
import { AdminWorkspace } from "@/components/admin";

export const metadata: Metadata = { title: "Platform bookings" };
export default function Page() { return <AdminWorkspace section="bookings" />; }
