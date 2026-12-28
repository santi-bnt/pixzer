const COLORS = Object.freeze({
  gb: [
    { id: "classic", label: "DMG light gray" },
    { id: "yellow", label: "Playful yellow" },
    { id: "teal", label: "Classic teal" },
    { id: "red", label: "Classic red" },
  ],
  gbc: [
    { id: "teal", label: "Classic teal" },
    { id: "berry", label: "Berry" },
    { id: "grape", label: "Grape" },
    { id: "kiwi", label: "Kiwi" },
  ],
  gba: [
    { id: "indigo", label: "Classic indigo" },
    { id: "arctic", label: "Arctic" },
    { id: "fuchsia", label: "Fuchsia" },
    { id: "glacier", label: "Glacier" },
  ],
  nds: [
    { id: "silver", label: "Classic silver" },
    { id: "electric-blue", label: "Electric blue" },
    { id: "graphite", label: "Graphite" },
    { id: "pink", label: "Pink" },
  ],
  n64: [
    { id: "gray", label: "Classic gray" },
    { id: "atomic-purple", label: "Atomic purple" },
    { id: "jungle-green", label: "Jungle green" },
    { id: "fire-orange", label: "Fire orange" },
  ],
});

export function getConsoleShellColors(consoleId) {
  return COLORS[consoleId]?.map((color) => ({ ...color })) ?? [];
}

export function consoleShellColorStorageKey(userId, consoleId) {
  if (typeof userId !== "string" || userId.length === 0 || !Object.hasOwn(COLORS, consoleId))
    throw new TypeError("invalid-console-shell-color-scope");
  return `pixzer:console-shell-color:${userId}:${consoleId}`;
}

export function normalizeConsoleShellColor(consoleId, value) {
  const colors = COLORS[consoleId];
  if (!colors) throw new TypeError("unsupported-console-shell-color");
  return colors.some((color) => color.id === value) ? value : colors[0].id;
}
