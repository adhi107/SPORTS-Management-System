import type { Metadata } from "next";
import { AdminWorkspace } from "@/components/admin";

export const metadata: Metadata = { title: "Platform dashboard" };
export default function Page() { return <AdminWorkspace section="dashboard" />; }
