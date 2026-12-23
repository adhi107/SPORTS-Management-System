import type { Metadata } from "next";
import { OwnerWorkspace } from "@/components/owner";

export const metadata: Metadata = { title: "Walk-ins and blocks" };
export default function Page() { return <OwnerWorkspace section="walk-ins" />; }
