import type { Metadata, Viewport } from "next";
import "@fontsource-variable/manrope";
import "@fontsource-variable/inter";
import "./globals.css";
import { Providers } from "@/components/providers";
import { Chrome } from "@/components/chrome";

export const metadata: Metadata = {
  title: { default: "Sportiva – Find your next game", template: "%s | Sportiva" },
  description: "Find and book courts, turfs, and sports venues near you.",
  applicationName: "Sportiva",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Sportiva" },
};
export const viewport: Viewport = {
  themeColor: "#f7f9f8",
  viewportFit: "cover",
};

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" data-scroll-behavior="smooth"><body><Providers><Chrome>{children}</Chrome></Providers></body></html>;
}
