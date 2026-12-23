import type { Metadata } from "next";
import { OwnerWorkspace } from "@/components/owner";

export const metadata: Metadata = { title: "Venue details" };
export default async function Page({ params }: { params: Promise<{ tenant: string; venue: string }> }) {
  const { tenant, venue } = await params;
  return <OwnerWorkspace section="venues" record={{ tenant, venue }} />;
}
