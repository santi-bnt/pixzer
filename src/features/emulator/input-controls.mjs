const DEFINITIONS = {
  gb: [
    ["up", "Up", 4, "ArrowUp"], ["down", "Down", 5, "ArrowDown"],
    ["left", "Left", 6, "ArrowLeft"], ["right", "Right", 7, "ArrowRight"],
    ["a", "A", 8, "KeyZ"], ["b", "B", 0, "KeyX"],
    ["select", "Select", 2, "ShiftLeft"], ["start", "Start", 3, "Enter"],
  ],
  gbc: [
    ["up", "Up", 4, "ArrowUp"], ["down", "Down", 5, "ArrowDown"],
    ["left", "Left", 6, "ArrowLeft"], ["right", "Right", 7, "ArrowRight"],
    ["a", "A", 8, "KeyZ"], ["b", "B", 0, "KeyX"],
    ["select", "Select", 2, "ShiftLeft"], ["start", "Start", 3, "Enter"],
  ],
  gba: [
    ["up", "Up", 4, "ArrowUp"], ["down", "Down", 5, "ArrowDown"],
    ["left", "Left", 6, "ArrowLeft"], ["right", "Right", 7, "ArrowRight"],
    ["a", "A", 8, "KeyZ"], ["b", "B", 0, "KeyX"],
    ["l", "L", 10, "KeyA"], ["r", "R", 11, "KeyS"],
    ["select", "Select", 2, "ShiftLeft"], ["start", "Start", 3, "Enter"],
  ],
  nds: [
    ["up", "Up", 4, "ArrowUp"], ["down", "Down", 5, "ArrowDown"],
    ["left", "Left", 6, "ArrowLeft"], ["right", "Right", 7, "ArrowRight"],
    ["a", "A", 8, "KeyZ"], ["b", "B", 0, "KeyX"],
    ["x", "X", 9, "KeyA"], ["y", "Y", 1, "KeyS"],
    ["l", "L", 10, "KeyQ"], ["r", "R", 11, "KeyW"],
    ["select", "Select", 2, "ShiftLeft"], ["start", "Start", 3, "Enter"],
  ],
  n64: [
    ["up", "D-pad up", 4, "ArrowUp"], ["down", "D-pad down", 5, "ArrowDown"],
    ["left", "D-pad left", 6, "ArrowLeft"], ["right", "D-pad right", 7, "ArrowRight"],
    ["a", "A", 0, "KeyZ"], ["b", "B", 1, "KeyX"],
    ["start", "Start", 3, "Enter"], ["l", "L", 10, "KeyQ"],
    ["r", "R", 11, "KeyE"], ["z", "Z", 12, "ShiftLeft"],
    ["stickRight", "Stick right", 16, "KeyD"], ["stickLeft", "Stick left", 17, "KeyA"],
    ["stickDown", "Stick down", 18, "KeyS"], ["stickUp", "Stick up", 19, "KeyW"],
    ["cRight", "C right", 20, "Numpad6"], ["cLeft", "C left", 21, "Numpad4"],
    ["cDown", "C down", 22, "Numpad2"], ["cUp", "C up", 23, "Numpad8"],
  ],
};

const ALLOWED_CODES = new Set([
  "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", "ShiftLeft", "ShiftRight",
  ...Array.from({ length: 26 }, (_, index) => `Key${String.fromCharCode(65 + index)}`),
  ...Array.from({ length: 10 }, (_, index) => `Digit${index}`),
  ...Array.from({ length: 10 }, (_, index) => `Numpad${index}`),
]);

export function subscribeControlPreferences(callback) {
  window.addEventListener("pixzer-control-preferences", callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener("pixzer-control-preferences", callback);
    window.removeEventListener("storage", callback);
  };
}

export function getConsoleActions(consoleId) {
  return DEFINITIONS[consoleId]?.map(([id, label, inputIndex]) => ({ id, label, inputIndex })) ?? [];
}

export function getDefaultKeyboardBindings(consoleId) {
  return Object.fromEntries((DEFINITIONS[consoleId] ?? []).map(([id, , , code]) => [id, code]));
}

export function controlPreferenceStorageKey(userId, consoleId) {
  if (typeof userId !== "string" || userId.length === 0 || !Object.hasOwn(DEFINITIONS, consoleId))
    throw new TypeError("invalid-control-preference-scope");
  return `pixzer:player-controls:${userId}:${consoleId}`;
}

export function controllerPlayerStorageKey(userId, gameId) {
  if (typeof userId !== "string" || userId.length === 0 || typeof gameId !== "string" || gameId.length === 0)
    throw new TypeError("invalid-controller-player-scope");
  return `pixzer:controller-players:${userId}:${gameId}`;
}

export function playerViewStorageKey(userId, consoleId) {
  if (typeof userId !== "string" || userId.length === 0 || !Object.hasOwn(DEFINITIONS, consoleId))
    throw new TypeError("invalid-player-view-scope");
  return `pixzer:player-view:${userId}:${consoleId}`;
}

export function normalizePlayerView(value) {
  return value === "solo" ? "solo" : "full";
}

export function normalizeControllerPlayerIndexes(value) {
  if (!Array.isArray(value)) return [0];
  const indexes = [...new Set(value.filter((index) => Number.isInteger(index) && index >= 0 && index <= 3))];
  return indexes.length > 0 ? indexes : [0];
}

export function normalizeKeyboardBindings(consoleId, value) {
  const defaults = getDefaultKeyboardBindings(consoleId);
  if (!value || typeof value !== "object" || Array.isArray(value)) return defaults;
  const result = {};
  const occupied = new Set();
  for (const action of Object.keys(defaults)) {
    const requested = value[action];
    const code = ALLOWED_CODES.has(requested) ? requested : defaults[action];
    const uniqueCode = occupied.has(code) ? defaults[action] : code;
    if (occupied.has(uniqueCode)) continue;
    result[action] = uniqueCode;
    occupied.add(uniqueCode);
  }
  return result;
}

export function rebindKeyboardAction(consoleId, current, action, code) {
  const bindings = normalizeKeyboardBindings(consoleId, current);
  if (!Object.hasOwn(bindings, action) || !ALLOWED_CODES.has(code))
    return { ok: false, reason: "unsupported-binding", bindings };
  const conflict = Object.entries(bindings).find(([other, assigned]) => other !== action && assigned === code)?.[0];
  if (conflict) return { ok: false, reason: "conflict", conflict, bindings };
  return { ok: true, bindings: { ...bindings, [action]: code } };
}

export function actionForKeyboardCode(consoleId, bindings, code) {
  const normalized = normalizeKeyboardBindings(consoleId, bindings);
  return Object.entries(normalized).find(([, assigned]) => assigned === code)?.[0] ?? null;
}

export function actionInputIndex(consoleId, action) {
  const definition = DEFINITIONS[consoleId]?.find(([id]) => id === action);
  return definition?.[2] ?? null;
}

export function actionLabel(consoleId, action) {
  const definition = DEFINITIONS[consoleId]?.find(([id]) => id === action);
  return definition?.[1] ?? action;
}

export function displayInputValue(inputIndex, pressed) {
  if (!pressed) return 0;
  return inputIndex >= 16 && inputIndex <= 23 ? 0x7fff : 1;
}

export function keyLabel(code) {
  return ({
    ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→",
    Enter: "Enter", ShiftLeft: "Shift", ShiftRight: "Right Shift",
  })[code] ?? (typeof code === "string" && code.startsWith("Key") ? code.slice(3) : code);
}

export function isAllowedKeyCode(code) {
  return ALLOWED_CODES.has(code);
}
