import type { NextConfig } from "next";

function trustedEmulatorParents(): string[] {
  const configured = process.env.PIXZER_EMULATOR_ALLOWED_PARENT_ORIGINS ?? "https://pixzer.vercel.app http://localhost:3000 http://127.0.0.1:3000";
  return configured.split(/[\s,]+/).flatMap((value) => {
    try {
      const url = new URL(value);
      const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
      if ((url.protocol !== "https:" && !(local && url.protocol === "http:")) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return [];
      return [url.origin];
    } catch {
      return [];
    }
  });
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{
      source: "/emulator/nds-frame.html",
      headers: [
        { key: "Content-Security-Policy", value: `default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self' ${trustedEmulatorParents().join(" ")}; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: https://cdn.emulatorjs.org; style-src 'self' 'unsafe-inline' https://cdn.emulatorjs.org; img-src 'self' data: blob:; font-src 'self' data: https://cdn.emulatorjs.org; media-src blob: data:; connect-src 'self' blob: https://cdn.emulatorjs.org; worker-src blob: https://cdn.emulatorjs.org; object-src 'none'` },
        { key: "Referrer-Policy", value: "strict-origin" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
      ],
    }];
  },
  images: {
    localPatterns: [{ pathname: "/console-hardware/**" }],
    remotePatterns: [{ protocol: "https", hostname: "images.igdb.com", pathname: "/igdb/image/upload/**" }],
  },
};

export default nextConfig;
