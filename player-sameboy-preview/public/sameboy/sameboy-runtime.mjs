const MAX_ROM_BYTES = 16 * 1024 * 1024;
const MAX_STATE_BYTES = 4 * 1024 * 1024;

/** Direct pixzer host for the pinned SameBoy libretro core. */
export async function createSameBoyRuntime({ createModule, canvas, audioContext, onDiagnostic, soundEnabled = true }) {
  if (!canvas || typeof createModule !== "function") throw new TypeError("SameBoy runtime dependencies are missing");
  const coreModule = await createModule();
  const context = canvas.getContext("2d", { alpha: false, desynchronized: true });
  if (!context) throw new Error("Canvas 2D is unavailable");
  const init = coreModule.cwrap("pz_init", "number", []);
  const load = coreModule.cwrap("pz_load", "number", ["number", "number"]);
  const run = coreModule.cwrap("pz_run", null, []);
  const setButtonsCore = coreModule.cwrap("pz_set_buttons", null, ["number"]);
  const widthCore = coreModule.cwrap("pz_width", "number", []);
  const heightCore = coreModule.cwrap("pz_height", "number", []);
  const pixelsCore = coreModule.cwrap("pz_pixels", "number", []);
  const audioFramesCore = coreModule.cwrap("pz_audio_frames", "number", []);
  const audioRateCore = coreModule.cwrap("pz_audio_rate", "number", []);
  const polledButtonsCore = coreModule.cwrap("pz_polled_buttons", "number", []);
  const audioCore = coreModule.cwrap("pz_audio", "number", []);
  const stateSizeCore = coreModule.cwrap("pz_state_size", "number", []);
  const saveCore = coreModule.cwrap("pz_save", "number", ["number", "number"]);
  const restoreCore = coreModule.cwrap("pz_restore", "number", ["number", "number"]);
  const resetCore = coreModule.cwrap("pz_reset", null, []);
  const unloadCore = coreModule.cwrap("pz_unload", null, []);
  const deinitCore = coreModule.cwrap("pz_deinit", null, []);
  const batteryPtrCore = coreModule.cwrap("pz_battery_ptr", "number", []);
  const batterySizeCore = coreModule.cwrap("pz_battery_size", "number", []);
  const restoreBatteryCore = coreModule.cwrap("pz_restore_battery", "number", ["number", "number"]);
  if (!init()) throw new Error("SameBoy libretro API initialization failed");

  let disposed = false;
  let loaded = false;
  let audioResumeAttempt = 0;
  let activeAudioResumeStartedAt = null;
  let imageData = null;
  let nextAudioTime = 0;
  const audioOutputGain = audioContext?.createGain?.() ?? null;
  if (audioOutputGain) {
    audioOutputGain.gain.value = soundEnabled ? 1 : 0;
    audioOutputGain.connect(audioContext.destination);
  }

  audioContext?.addEventListener?.("statechange", () => {
    if (audioContext.state !== "running" || activeAudioResumeStartedAt === null) return;
    const startedAt = activeAudioResumeStartedAt;
    activeAudioResumeStartedAt = null;
    onDiagnostic?.({ operation: "audio-resume", event: "completed", durationMs: Math.max(0, Math.round(performance.now() - startedAt)) });
  });

  function assertLive() {
    if (disposed) throw new Error("SameBoy runtime is disposed");
  }

  function copyIn(bytes, operation) {
    if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0 || bytes.byteLength > MAX_STATE_BYTES) {
      throw new RangeError("Save data is outside the accepted size");
    }
    const ptr = coreModule._malloc(bytes.byteLength);
    if (!ptr) throw new Error("SameBoy could not allocate save memory");
    try {
      coreModule.HEAPU8.set(bytes, ptr);
      return operation(ptr, bytes.byteLength);
    } finally {
      coreModule._free(ptr);
    }
  }

  function queueAudio() {
    if (!audioContext || audioContext.state !== "running") return;
    const frames = audioFramesCore();
    if (!frames) return;
    const pointer = audioCore();
    const stereo = new Int16Array(coreModule.HEAP16.buffer, pointer, frames * 2);
    const sampleRate = audioRateCore();
    if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 192000) return;
    const buffer = audioContext.createBuffer(2, frames, sampleRate);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);
    for (let i = 0; i < frames; i += 1) {
      left[i] = stereo[i * 2] / 32768;
      right[i] = stereo[i * 2 + 1] / 32768;
    }
    const source = audioContext.createBufferSource();
    source.buffer = buffer;
    source.connect(audioOutputGain ?? audioContext.destination);
    // Keep successive frame buffers contiguous. A fixed lead added on every
    // RAF tick creates a gap even when the next buffer is already scheduled.
    const startAt = Math.max(audioContext.currentTime, nextAudioTime);
    source.start(startAt);
    nextAudioTime = startAt + buffer.duration;
    source.onended = () => source.disconnect();
  }

  return {
    async loadRom(rom) {
      assertLive();
      if (loaded) unloadCore();
      if (!(rom instanceof Uint8Array) || rom.byteLength < 0x150 || rom.byteLength > MAX_ROM_BYTES) {
        throw new RangeError("ROM is outside the accepted Game Boy size");
      }
      const pzLoadStartedAt = performance.now();
      onDiagnostic?.({ operation: "sameboy-pz-load", event: "started" });
      try {
        loaded = Boolean(copyIn(rom, load));
        if (!loaded) throw new Error("SameBoy rejected the ROM");
        onDiagnostic?.({ operation: "sameboy-pz-load", event: "completed", durationMs: Math.max(0, Math.round(performance.now() - pzLoadStartedAt)) });
      } catch (error) {
        onDiagnostic?.({ operation: "sameboy-pz-load", event: "failed", durationMs: Math.max(0, Math.round(performance.now() - pzLoadStartedAt)), internalError: "sameboy-load-failed" });
        throw error;
      }
      this.runFrame();
    },
    setButtons(mask) {
      assertLive();
      if (!Number.isInteger(mask) || mask < 0 || mask > 0xffff) throw new RangeError("Invalid button mask");
      setButtonsCore(mask);
    },
    getAudioStats() { return { frames: audioFramesCore(), sampleRate: audioRateCore() }; },
    setSoundEnabled(enabled) {
      if (typeof enabled !== "boolean") return false;
      if (audioOutputGain) audioOutputGain.gain.value = enabled ? 1 : 0;
      return true;
    },
    getPolledButtons() { return polledButtonsCore(); },
    resumeAudio() {
      assertLive();
      if (!audioContext || audioContext.state === "running") return Promise.resolve(Boolean(audioContext));

      const attempt = ++audioResumeAttempt;
      const startedAt = performance.now();
      activeAudioResumeStartedAt = startedAt;
      onDiagnostic?.({ operation: "audio-resume", event: "started" });
      let resumeResult;
      try {
        // Invoke resume synchronously from the iframe's trusted user gesture.
        resumeResult = audioContext.resume();
      } catch {
        if (attempt === audioResumeAttempt) {
          activeAudioResumeStartedAt = null;
          onDiagnostic?.({ operation: "audio-resume", event: "failed", durationMs: Math.max(0, Math.round(performance.now() - startedAt)), internalError: "audio-resume-rejected" });
        }
        return Promise.resolve(false);
      }

      const pendingTimer = setTimeout(() => {
        if (attempt === audioResumeAttempt && audioContext.state !== "running") {
          onDiagnostic?.({ operation: "audio-resume", event: "pending", durationMs: Math.max(0, Math.round(performance.now() - startedAt)) });
        }
      }, 2500);
      pendingTimer?.unref?.();
      return Promise.resolve(resumeResult).then(
        () => {
          const running = audioContext.state === "running";
          if (attempt === audioResumeAttempt && activeAudioResumeStartedAt === startedAt) {
            activeAudioResumeStartedAt = null;
            onDiagnostic?.({ operation: "audio-resume", event: running ? "completed" : "failed", durationMs: Math.max(0, Math.round(performance.now() - startedAt)), ...(!running ? { internalError: "audio-resume-rejected" } : {}) });
          }
          return running;
        },
        () => {
          if (attempt === audioResumeAttempt && activeAudioResumeStartedAt === startedAt) {
            activeAudioResumeStartedAt = null;
            onDiagnostic?.({ operation: "audio-resume", event: "failed", durationMs: Math.max(0, Math.round(performance.now() - startedAt)), internalError: "audio-resume-rejected" });
          }
          return false;
        },
      ).finally(() => {
        clearTimeout(pendingTimer);
      });
    },
    runFrame() {
      assertLive();
      if (!loaded) return false;
      run();
      const width = widthCore();
      const height = heightCore();
      if (!width || !height || width > 256 || height > 224) return false;
      if (!imageData || imageData.width !== width || imageData.height !== height) {
        canvas.width = width;
        canvas.height = height;
        imageData = context.createImageData(width, height);
      }
      const source = new Uint32Array(coreModule.HEAPU8.buffer, pixelsCore(), width * height);
      for (let i = 0; i < source.length; i += 1) {
        const pixel = source[i];
        const offset = i * 4;
        imageData.data[offset] = (pixel >>> 16) & 0xff;
        imageData.data[offset + 1] = (pixel >>> 8) & 0xff;
        imageData.data[offset + 2] = pixel & 0xff;
        imageData.data[offset + 3] = 0xff;
      }
      context.putImageData(imageData, 0, 0);
      queueAudio();
      return true;
    },
    saveState() {
      assertLive();
      const size = stateSizeCore();
      if (!loaded || !size || size > MAX_STATE_BYTES) throw new Error("SameBoy state size is invalid");
      const ptr = coreModule._malloc(size);
      if (!ptr) throw new Error("SameBoy could not allocate save state");
      try {
        if (!saveCore(ptr, size)) throw new Error("SameBoy failed to save state");
        return coreModule.HEAPU8.slice(ptr, ptr + size);
      } finally {
        coreModule._free(ptr);
      }
    },
    restoreState(bytes) {
      assertLive();
      if (!loaded) throw new Error("No Game Boy ROM is loaded");
      if (!copyIn(bytes, restoreCore)) throw new Error("SameBoy rejected save state");
      return this.runFrame();
    },
    saveBattery() {
      assertLive();
      const size = batterySizeCore();
      const ptr = batteryPtrCore();
      return size && ptr ? coreModule.HEAPU8.slice(ptr, ptr + size) : new Uint8Array();
    },
    restoreBattery(bytes) {
      assertLive();
      if (!loaded) throw new Error("No Game Boy ROM is loaded");
      if (!(bytes instanceof Uint8Array) || bytes.byteLength > MAX_STATE_BYTES) throw new RangeError("Battery data is outside the accepted size");
      if (bytes.byteLength === 0) return true;
      return Boolean(copyIn(bytes, restoreBatteryCore));
    },
    reset() {
      assertLive();
      if (loaded) resetCore();
    },
    dispose() {
      if (disposed) return;
      deinitCore();
      try { audioOutputGain?.disconnect(); } catch { /* Audio context may already be closed. */ }
      disposed = true;
      loaded = false;
    },
  };
}
