import type { NextConfig } from "next";

const upstream = process.env.SPORTIVA_API_URL ?? "http://127.0.0.1:8000";

const config: NextConfig = {
  agentRules: false,
  devIndicators: false,
  experimental: { agentUpgrade: false },
  output: "standalone",
  distDir: process.env.SPORTIVA_BUILD_DIR ?? ".next",
  poweredByHeader: false,
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${upstream}/api/:path*` },
      { source: "/health/:path*", destination: `${upstream}/health/:path*` },
    ];
  },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
        { key: "Content-Security-Policy", value: [
          "default-src 'self'", "base-uri 'self'", "object-src 'none'", "frame-ancestors 'none'",
          "form-action 'self'", "img-src 'self' data: blob:", "font-src 'self'",
          "style-src 'self' 'unsafe-inline'",
          `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
          "connect-src 'self'",
        ].join("; ") },
      ],
    }];
  },
};
export default config;
