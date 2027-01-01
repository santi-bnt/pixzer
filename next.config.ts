import type { NextConfig } from "next";
import { playerFrameSourcePolicy } from "./src/features/emulator/player-frame-policy.mjs";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/play/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value: playerFrameSourcePolicy(
              process.env.PIXZER_EMULATOR_PLAYER_ORIGIN,
              process.env.NODE_ENV,
              process.env.VERCEL_ENV,
              process.env.PIXZER_SAMEBOY_PLAYER_ORIGIN,
            ),
          },
        ],
      },
    ];
  },
  images: {
    localPatterns: [
      { pathname: "/console-hardware/**" },
      { pathname: "/brand/**" },
    ],
    remotePatterns: [{ protocol: "https", hostname: "images.igdb.com", pathname: "/igdb/image/upload/**" }],
  },
};

export default nextConfig;
