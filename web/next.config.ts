import path from "node:path";
import type { NextConfig } from "next";

const api = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4210";
if (process.env.VERCEL && !process.env.NEXT_PUBLIC_API_URL) throw new Error("Set NEXT_PUBLIC_API_URL");
const tiles = "https://tiles.openfreemap.org";
const dev = process.env.NODE_ENV === "development";

const csp = [
  "default-src 'self'",
  // Next.js injects inline bootstrap scripts; removing 'unsafe-inline' needs a nonce per request.
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${tiles}`,
  "font-src 'self'",
  "worker-src 'self' blob:",
  `connect-src 'self' ${api} ${api.replace(/^http/, "ws")} ${tiles}${dev ? " ws:" : ""}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const config: NextConfig = {
  transpilePackages: ["@fleet/shared"],
  turbopack: { root: path.join(import.meta.dirname, "..") },
  poweredByHeader: false,
  // The API is reached through this site, so its session cookie is always first-party.
  rewrites: async () => [{ source: "/api/:path*", destination: `${api}/:path*` }],
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: csp },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "same-origin" },
      ],
    },
  ],
};

export default config;
