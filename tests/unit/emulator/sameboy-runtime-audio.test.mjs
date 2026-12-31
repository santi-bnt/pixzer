import test from "node:test";
import assert from "node:assert/strict";
import { createSameBoyRuntime } from "../../../player-origin/sameboy-build/sameboy-runtime.mjs";

function createFixture() {
  const heap = new ArrayBuffer(2 * 1024 * 1024);
  const bytes = new Uint8Array(heap);
  let runCount = 0;
  let resumeCalls = 0;
  const buffers = [];
  const gains = [];
  const functions = {
    pz_init: () => 1,
    pz_load: () => 1,
    pz_run: () => { runCount += 1; },
    pz_set_buttons: () => {},
    pz_width: () => 160,
    pz_height: () => 144,
    pz_pixels: () => 0,
    pz_audio_frames: () => 733,
    pz_audio_rate: () => 48000,
    pz_polled_buttons: () => 0,
    pz_audio: () => 131072,
    pz_state_size: () => 0,
    pz_save: () => 1,
    pz_restore: () => 1,
    pz_reset: () => {},
    pz_unload: () => {},
    pz_deinit: () => {},
    pz_battery_ptr: () => 0,
    pz_battery_size: () => 0,
    pz_restore_battery: () => 1,
  };
  const coreModule = {
    HEAPU8: bytes,
    HEAP16: new Int16Array(heap),
    cwrap: (name) => functions[name],
    _malloc: () => 65536,
    _free: () => {},
  };
  const canvas = {
    getContext: () => ({
      createImageData: (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
      putImageData: () => {},
    }),
  };
  const audioContext = {
    state: "suspended",
    currentTime: 1,
    destination: {},
    resume: () => { resumeCalls += 1; return new Promise(() => {}); },
    createGain: () => {
      const gain = { gain: { value: 1 }, connect: () => {} };
      gains.push(gain);
      return gain;
    },
    createBuffer: (channels, frames, sampleRate) => {
      buffers.push({ channels, frames, sampleRate });
      return {
        duration: frames / sampleRate,
        getChannelData: () => new Float32Array(frames),
      };
    },
    createBufferSource: () => ({ connect: () => {}, start: () => {}, disconnect: () => {}, onended: null }),
  };
  return {
    audioContext,
    buffers,
    gains,
    get runCount() { return runCount; },
    get resumeCalls() { return resumeCalls; },
    create: () => createSameBoyRuntime({ createModule: async () => coreModule, canvas, audioContext }),
  };
}

test("SameBoy runs while audio resume is pending and uses the core stereo sample rate", async () => {
  const fixture = createFixture();
  const runtime = await fixture.create();

  const launchResult = await Promise.race([
    runtime.loadRom(new Uint8Array(0x200)).then(() => "loaded"),
    new Promise((resolve) => setTimeout(() => resolve("blocked"), 200)),
  ]);
  assert.equal(launchResult, "loaded");
  assert.equal(fixture.resumeCalls, 0, "ROM startup must not call AudioContext.resume");
  assert.equal(fixture.runCount, 1, "the first frame must execute while audio is suspended");
  assert.deepEqual(runtime.getAudioStats(), { frames: 733, sampleRate: 48000 });
  assert.equal(fixture.gains[0].gain.value, 1, "sound starts enabled without changing multimedia volume");
  runtime.setSoundEnabled(false);
  assert.equal(fixture.gains[0].gain.value, 0);
  runtime.setSoundEnabled(true);
  assert.equal(fixture.gains[0].gain.value, 1);
  assert.deepEqual(fixture.buffers, [], "suspended audio must not queue stale samples");

  const resume = runtime.resumeAudio();
  const retry = runtime.resumeAudio();
  assert.notStrictEqual(retry, resume, "a new user gesture must be allowed to retry a pending resume");
  assert.equal(fixture.resumeCalls, 2);
  assert.equal(runtime.runFrame(), true, "frames keep rendering while resume remains pending");
  assert.equal(fixture.runCount, 2);

  fixture.audioContext.state = "running";
  assert.equal(runtime.runFrame(), true);
  assert.deepEqual(fixture.buffers, [{ channels: 2, frames: 733, sampleRate: 48000 }]);
  runtime.dispose();
});
