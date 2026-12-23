import type { Metadata } from "next";
import { AdminWorkspace } from "@/components/admin";

export const metadata: Metadata = { title: "Persona details" };
export default async function Page({ params }: { params: Promise<{ preset: string }> }) {
  const { preset } = await params;
  return <AdminWorkspace section="personas" preset={preset} />;
}
