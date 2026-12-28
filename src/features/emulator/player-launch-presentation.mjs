const phaseCopy = Object.freeze({
  idle: {
    title: "Ready to play",
    detail: "pixzer will verify the private game file before starting it in your browser.",
  },
  downloading: {
    title: "Downloading your game",
    detail: "Retrieving the game through your authenticated library connection.",
  },
  verifying: {
    title: "Verifying the game file",
    detail: "Checking its recorded size and calculating a checksum before launch.",
  },
  launching: {
    title: "Preparing the player",
    detail: "Sending the verified game to pixzer’s isolated emulator frame.",
  },
  loading: {
    title: "Starting the emulator",
    detail: "Loading the Game Boy core. The player will appear when it is ready.",
  },
  error: {
    title: "The player could not start",
    detail: "Your game was not reported as running. Review the message below and try again when the issue is resolved.",
  },
});

export function getPlayerLaunchCopy(phase) {
  return phaseCopy[phase] ?? phaseCopy.error;
}

export function formatPlayerFileSize(bytes) {
  if (!Number.isSafeInteger(bytes) || bytes < 0) return "Size unavailable";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}
