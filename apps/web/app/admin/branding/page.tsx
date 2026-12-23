import type { Metadata } from "next";
import { AdminWorkspace } from "@/components/admin";

export const metadata: Metadata = { title: "Platform branding" };
export default function Page() { return <AdminWorkspace section="branding" />; }
