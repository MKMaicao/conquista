import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@conquista/ui"],
  // O selo flutuante de desenvolvimento cobria o canto da barra inferior da partida.
  devIndicators: false,
};

export default nextConfig;
