import type { Metadata } from "next";
import { OwnerWorkspace } from "@/components/owner";

export const metadata: Metadata = { title: "Manage venues" };
export default function Page() { return <OwnerWorkspace section="venues" />; }
