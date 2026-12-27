# Game Boy control rebuild

## Verified failure

`getConsoleActions(consoleId)` returned a new array on every `ConsolePlayer` render. `assignKeyboardBinding` listed that array in its dependencies, so every pressed-state render recreated `assignKeyboardBinding`, `handleKey`, and the keyboard effect. The effect cleanup calls `releaseAllInputs`. A physical keydown or pointerdown therefore reached the input router and then was released by React cleanup before the user's real keyup or pointerup. This explains why the controls appeared to emit an input in harness logs but did not stay active long enough for the game to respond.

`controlActions` is now memoized by console ID. The keyboard effect remains fully dependent on its callbacks, and cleanup still releases inputs on actual focus loss, menu/configuration changes, and unmount.

## Input path

1. Pointer controls use Pointer Events, pointer capture, and one source ID per pointer. The D-pad tracks each pointer independently and computes all eight directions plus a neutral center. A finger can move between sectors without lifting.
2. `PlayerInputRouter` owns logical actions per source. It sends a core transition only when the first owner presses or the last owner releases an action, so simultaneous keyboard, pointer, and gamepad holds do not release each other.
3. Keyboard presses pass through the parent keyboard handler or the iframe's capture listener and `key-input` message. Both routes resolve the user's current binding into the same logical action.
4. `sendInput` posts `pixzer-input` to the player origin with the session nonce, action index, value, and N64 player indexes only for N64.
5. `player-frame.html` checks parent origin, nonce, action/value bounds, and calls `EJS_emulator.gameManager.simulateInput(player, index, value)`.
6. EmulatorJS `GameManager.js` wraps the pinned core's `simulate_input` export. The GB maps agree with the pinned EmulatorJS `gameboy` control scheme: B=0, Select=2, Start=3, directions=4–7, A=8.

The final step is tested against pixels: the regression reads a screenshot of the actual WebGL canvas inside `player-frame.html`. Holding Enter must change the 2048 title framebuffer; holding the D-pad's right region must change the running game's framebuffer. The test also holds two browser touch contacts simultaneously, glides one finger from right to up, and ends contacts independently. It checks that each down remains held until its matching keyup or pointerup reaches the core adapter. The old passive touchstart.preventDefault() handler was removed; touch-action:none now suppresses browser gestures in the controls without a passive-listener error.

## Skin geometry and feedback

The Modern skin has separate normalized maps for mobile portrait, mobile landscape, tablet, and desktop. Screen rendering keeps the Game Boy 10:9 ratio. The displayed D-pad art is a single rounded SVG path; its full square hit area is separate and supports eight directions, neutral center, and pointer glide. Face and utility buttons retain real keyboard binding labels on fine-pointer devices and hide those hints on narrow touch layouts.

The other GB modes remain in place: Classic uses the existing photograph and its existing coordinate map; Transparent keeps configurable opacity and edge-positioned controls; Solo keeps the maximized game view and floating menu. No other console layout is modified.

## Reference code reviewed

- Delta `Delta/Emulation/GameViewController.swift`: `DefaultInputMapping`, controller-skin input routing, and `GameViewController`'s handling of controller input events.
- DeltaCore `DeltaCore/Model/ControllerSkin.swift`: `ControllerSkin.Item` reads normalized item frames, input values, masks, and `extendedEdges`; extended edges expand a hit frame separately from the visible artwork.
- DeltaCore `DeltaCore/UI/Controller/TouchInputView.swift`: touch begin/move/end forwarding, normalized coordinates, and cancellation release.
- DeltaCore `DeltaCore/Model/GameControllerStateManager.swift`: `activate(_:value:)` and `deactivate(_:)` keep logical input state across multiple activations before notifying receivers.
- SameBoy `SDL/main.c`: `handle_event` maps keyboard and controller down/up to `GB_set_key_state`; analog axes and hats explicitly release opposing and neutral directions.
- RetroArch `input/input_overlay.h` and `input/input_overlay.c`: overlay descriptors keep artwork separate from rectangular/radial hitboxes, directional controls support eight-way mappings, and touch masks track held pointer ownership.

Delta's repository is AGPL-3.0. SameBoy's `LICENSE` uses the Expat license for the repository apart from its iOS and HexFiend directories. RetroArch is GPL-3.0. DeltaCore's source was read directly, but no Delta/DeltaCore source or artwork was copied into pixzer; pixzer uses original TypeScript, CSS and SVG.

## Validation boundary

`tests/e2e/input-manager-regression.spec.mjs` runs the real `ConsolePlayer` and real pinned EmulatorJS/Gambatte in a browser using the local 2048 test ROM. It validates framebuffer changes, held-input ownership, cleanup, settings, skin changes, and no second download/core. It is not an authenticated My Library session. Edge's native browser bridge is unavailable in this environment, so authenticated manual verification remains outstanding.
