# SameBoy Preview player origin

This Vercel project contains only the pinned, reproducible SameBoy static player bundle in `public/`. It has no ROMs, saves, credentials, tokens, account information, API routes, Supabase client, or EmulatorJS assets.

The parent app downloads and verifies a private ROM, then transfers the bytes to this cross-origin iframe with nonce-bound `postMessage`. The frame keeps the app's existing sandbox, validates the exact parent origin and launch nonce, and serves only the exact parent origin listed in `allowed-parent-origins.json` through `frame-ancestors`.

`npm run build` verifies the exact nine-file bundle and its SHA-256 values before Vercel serves `public/` as static files. The package provenance and notices are in `DISTRIBUTION.md` and `public/licenses/`.
