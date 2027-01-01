export const GAME_BOY_CONTROL_IDS = ["dpad", "a", "b", "start", "select"];

const MIN_SCALE = 0.72;
const MAX_SCALE = 1.32;
const MAX_OFFSET = 0.5;
const GAP = 0.004;

export function defaultGameBoyControlLayout() {
  const controls = Object.fromEntries(GAME_BOY_CONTROL_IDS.map((id) => [id, { dx: 0, dy: 0, scale: 1 }]));
  return { version: 1, portrait: structuredClone(controls), landscape: structuredClone(controls) };
}

export function parseGameBoyControlLayout(value) {
  let candidate = value;
  if (typeof value === "string") {
    try { candidate = JSON.parse(value); } catch { return null; }
  }
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate) || candidate.version !== 1) return null;
  const output = { version: 1 };
  for (const orientation of ["portrait", "landscape"]) {
    const group = candidate[orientation];
    if (!group || typeof group !== "object" || Array.isArray(group)) return null;
    output[orientation] = {};
    for (const id of GAME_BOY_CONTROL_IDS) {
      const item = group[id];
      if (!item || typeof item !== "object" || Array.isArray(item)) return null;
      if (![item.dx, item.dy, item.scale].every(Number.isFinite)) return null;
      if (Math.abs(item.dx) > MAX_OFFSET || Math.abs(item.dy) > MAX_OFFSET || item.scale < MIN_SCALE || item.scale > MAX_SCALE) return null;
      output[orientation][id] = { dx: item.dx, dy: item.dy, scale: item.scale };
    }
  }
  return output;
}

export function adjustGameBoyControlRects(baseRects, adjustments) {
  return Object.fromEntries(GAME_BOY_CONTROL_IDS.map((id) => {
    const rect = baseRects[id];
    const adjustment = adjustments[id];
    const width = rect.width * adjustment.scale;
    const height = rect.height * adjustment.scale;
    return [id, {
      left: rect.left + (rect.width - width) / 2 + adjustment.dx,
      top: rect.top + (rect.height - height) / 2 + adjustment.dy,
      width,
      height,
    }];
  }));
}

export function isValidGameBoyControlRects(rects, screenRect) {
  const values = GAME_BOY_CONTROL_IDS.map((id) => rects[id]);
  if (values.some((rect) => !rect || ![rect.left, rect.top, rect.width, rect.height].every(Number.isFinite)
    || rect.left < 0 || rect.top < 0 || rect.width <= 0 || rect.height <= 0
    || rect.left + rect.width > 1 || rect.top + rect.height > 1)) return false;
  const intersects = (a, b) => a.left < b.left + b.width + GAP && a.left + a.width + GAP > b.left
    && a.top < b.top + b.height + GAP && a.top + a.height + GAP > b.top;
  if (screenRect && values.some((rect) => intersects(rect, screenRect))) return false;
  for (let first = 0; first < values.length; first += 1) {
    for (let second = first + 1; second < values.length; second += 1) {
      if (intersects(values[first], values[second])) return false;
    }
  }
  return true;
}
