import type { Metadata } from "next";
import { AdminWorkspace } from "@/components/admin";

export const metadata: Metadata = { title: "Organization details" };
export default async function Page({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  return <AdminWorkspace section="tenants" organization={tenant} />;
}
