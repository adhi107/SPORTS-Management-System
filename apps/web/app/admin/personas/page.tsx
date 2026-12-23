import type { Metadata } from "next";
import { AdminWorkspace } from "@/components/admin";

export const metadata: Metadata = { title: "Owner personas" };
export default function Page() { return <AdminWorkspace section="personas" />; }
