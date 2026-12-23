import type { Metadata } from "next";
import { OwnerWorkspace } from "@/components/owner";

export const metadata: Metadata = { title: "Business analytics" };
export default function Page() { return <OwnerWorkspace section="analytics" />; }
