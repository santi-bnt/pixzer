const LABEL_MODES = new Set(["console", "keys", "both", "none"]);

export function controlLabelPreferenceStorageKey(userId, consoleId) {
  if (typeof userId !== "string" || userId.length === 0 || typeof consoleId !== "string" || !consoleId.length)
    throw new TypeError("invalid-control-label-scope");
  return `pixzer:control-labels:${userId}:${consoleId}`;
}

export function normalizeControlLabelMode(value) {
  return typeof value === "string" && LABEL_MODES.has(value) ? value : null;
}

export function defaultControlLabelMode(touchPrimary) {
  return touchPrimary ? "console" : "both";
}
