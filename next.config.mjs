// The backend the browser's /api/v1 requests are passed on to. Read on the server only: the browser
// sees this app's origin and never the backend's address.
const backend = (process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080")
  .replace(/\/+$/, "")
  .replace(/\/api\/v1$/, "");

/** @type {import('next').NextConfig} */
const nextConfig = {
  // A self-contained server in .next/standalone, used by docker/Dockerfile.
  output: "standalone",
  reactCompiler: true,
  compiler: {
    removeConsole: process.env.NODE_ENV === "production",
  },
  experimental: {
    // Requests passed on to the backend are held in memory first, up to this much: room for the
    // backend's largest Data Package upload (256 MiB) plus multipart framing. The backend enforces the limit.
    proxyClientMaxBodySize: "270mb",
    // Next's dev rewrite proxy defaults to 30s, which cuts off slow Explore /ask model-gateway runs
    // even when the backend finishes with 201. Keep the proxy open past the 180s minimum.
    proxyTimeout: 240_000,
  },
  async rewrites() {
    return [{ source: "/api/v1/:path*", destination: `${backend}/api/v1/:path*` }];
  },
  async headers() {
    // The sign-in link carries its token in the fragment; no referrer leaves this page either way.
    return [{ source: "/auth/verify", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] }];
  },
  async redirects() {
    return [
      {
        source: "/dashboard",
        destination: "/dashboard/default",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
