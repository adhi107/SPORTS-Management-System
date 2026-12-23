import type { Metadata } from "next";
import { AdminWorkspace } from "@/components/admin";

export const metadata: Metadata = { title: "Organizations" };
export default function Page() { return <AdminWorkspace section="tenants" />; }
