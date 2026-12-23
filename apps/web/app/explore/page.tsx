import type { Metadata } from "next";
import { Marketplace } from "@/components/marketplace";

export const metadata: Metadata = { title: "Explore venues" };
export default async function Explore({ searchParams }: { searchParams: Promise<{ sport?: string | string[] }> }) {
  const { sport } = await searchParams;
  const initialSport = typeof sport === "string" && /^[a-z0-9-]{1,50}$/.test(sport) ? sport : "";
  return <Marketplace key={initialSport} explore initialSport={initialSport} />;
}
