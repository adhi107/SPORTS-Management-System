import type { Metadata } from "next";
import { OwnerWorkspace } from "@/components/owner";

export const metadata: Metadata = { title: "Owner dashboard" };
export default function Page() { return <OwnerWorkspace section="dashboard" />; }
