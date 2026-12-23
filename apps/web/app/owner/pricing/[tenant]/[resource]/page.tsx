import type { Metadata } from "next";
import { OwnerWorkspace } from "@/components/owner";

export const metadata: Metadata = { title: "Resource pricing" };
export default async function Page({ params }: { params: Promise<{ tenant: string; resource: string }> }) {
  const { tenant, resource } = await params;
  return <OwnerWorkspace section="pricing" record={{ tenant, resource }} />;
}
