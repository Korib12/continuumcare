/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  async rewrites() {
    return [
      {
        source: "/api/backend/:path*",
        destination: "https://continuumcare-production.up.railway.app/:path*",
      },
    ];
  },
};

module.exports = nextConfig;
