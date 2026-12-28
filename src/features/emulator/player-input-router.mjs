export class PlayerInputRouter {
  constructor() {
    this.sources = new Map();
    this.owners = new Map();
  }

  setSourceActions(source, requestedActions) {
    if (typeof source !== "string" || source.length === 0) throw new TypeError("invalid-input-source");
    const requested = new Set(requestedActions);
    if ([...requested].some((action) => typeof action !== "string" || action.length === 0)) throw new TypeError("invalid-input-action");
    const current = this.sources.get(source) ?? new Set();
    const transitions = [];

    for (const action of current) {
      if (requested.has(action)) continue;
      const owners = this.owners.get(action);
      owners?.delete(source);
      if (owners?.size === 0) {
        this.owners.delete(action);
        transitions.push({ action, pressed: false });
      }
    }

    for (const action of requested) {
      if (current.has(action)) continue;
      const owners = this.owners.get(action) ?? new Set();
      const wasPressed = owners.size > 0;
      owners.add(source);
      this.owners.set(action, owners);
      if (!wasPressed) transitions.push({ action, pressed: true });
    }

    if (requested.size > 0) this.sources.set(source, requested);
    else this.sources.delete(source);
    return transitions;
  }

  releaseSource(source) {
    return this.setSourceActions(source, []);
  }

  clear() {
    const transitions = [...this.owners.keys()].map((action) => ({ action, pressed: false }));
    this.sources.clear();
    this.owners.clear();
    return transitions;
  }

  pressedActions() {
    return new Set(this.owners.keys());
  }
}

export function dpadActionsAt(x, y, width, height, neutralRadius = 0.2) {
  for (const value of [x, y, width, height, neutralRadius]) {
    if (!Number.isFinite(value)) throw new TypeError("invalid-dpad-coordinate");
  }
  if (width <= 0 || height <= 0 || neutralRadius < 0 || neutralRadius >= 1) return [];
  const dx = (x / width - 0.5) * 2;
  const dy = (y / height - 0.5) * 2;
  const radius = Math.hypot(dx, dy);
  if (radius < neutralRadius) return [];
  const sector = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
  const directions = [
    ["right"], ["right", "down"], ["down"], ["down", "left"],
    ["left"], ["left", "up"], ["up"], ["up", "right"],
  ];
  return directions[((sector % 8) + 8) % 8];
}
