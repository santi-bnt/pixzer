# SameBoy production player origin

Static, isolated SameBoy assets for the pixzer production app. This project contains no ROMs, user data, tokens, APIs, or credentials. Its only embedding parent is `https://pixzer.vercel.app`.

The nine static bundle files and their hashes are pinned in `verify-bundle.mjs`; the Vercel build runs that verifier before serving `public/`. This project is separate from both the multi-console player and the Preview player.

Publishing this static origin does not enable SameBoy in pixzer. The app continues to use EmulatorJS until its production engine setting is intentionally changed.
