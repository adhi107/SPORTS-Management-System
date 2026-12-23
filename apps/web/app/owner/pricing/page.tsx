import type { Metadata } from "next";
import { OwnerWorkspace } from "@/components/owner";

export const metadata: Metadata = { title: "Manage pricing" };
export default function Page() { return <OwnerWorkspace section="pricing" />; }
