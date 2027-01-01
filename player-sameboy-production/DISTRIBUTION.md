# SameBoy production distribution

The deployed bundle is copied byte-for-byte from the reviewed SameBoy package in `player-sameboy-preview/public/`. Verify the exact nine-file bundle with `node verify-bundle.mjs` before deployment.

The production-only `frame-ancestors` is `https://pixzer.vercel.app` (plus the player document's own origin). No preview parent, wildcard, `vercel.com`, or `vercel.live` is authorized.
