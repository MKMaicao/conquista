import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@conquista/ui"],
  // O selo flutuante de desenvolvimento cobria o canto da barra inferior da partida.
  devIndicators: false,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // O jogo não pode ser embutido em outro site (clickjacking: clique "por baixo" da página).
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
