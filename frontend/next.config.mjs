/**
 * Job Radar builds as a fully static site (`out/`), so it can be served by GitHub Pages
 * (or Vercel / any static host). Set NEXT_PUBLIC_BASE_PATH=/jobradar for a GitHub Pages
 * project site; leave it empty for a root domain.
 * @type {import('next').NextConfig}
 */
const basePath = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/$/, "");

const nextConfig = {
  output: "export",
  trailingSlash: true,
  basePath: basePath || undefined,
  images: { unoptimized: true },
  reactStrictMode: true,
  poweredByHeader: false,
};

export default nextConfig;
