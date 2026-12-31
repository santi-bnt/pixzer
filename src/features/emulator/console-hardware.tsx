"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { ConsoleId } from "@/features/player/contracts";
import type { ControlLabelMode } from "@/features/emulator/control-label-preferences.mjs";
import { keyLabel } from "@/features/emulator/input-controls.mjs";
import { subscribeControlPreferences } from "@/features/emulator/input-controls.mjs";
import { GAME_BOY_DMG01_GEOMETRY, normalizedRectStyle } from "@/features/emulator/console-geometry";
import { PIXZER_GB_MODERN_SKIN } from "@/features/emulator/console-skins";
import { adjustGameBoyControlRects, defaultGameBoyControlLayout, isValidGameBoyControlRects, type GameBoyControlId, type GameBoyControlLayout, type GameBoyControlRect } from "@/features/emulator/control-layout-preferences.mjs";
import { dpadActionsAt } from "@/features/emulator/player-input-router.mjs";
import { ConsoleArtwork, Nintendo64ControllerArtwork } from "@/features/emulator/console-artwork";
import styles from "./console-hardware.module.css";

type Action = { id: string; label: string; inputIndex: number };
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }

type Props = {
  consoleId: ConsoleId;
  shellColor: string;
  solo: boolean;
  touchOpen?: boolean;
  screen: ReactNode;
  actions: Action[];
  bindings: Record<string, string>;
  onAction: (action: string, pressed: boolean, source?: string) => void;
  onAnalog: (index: number, value: number) => void;
  visualMode?: "modern" | "classic" | "transparent" | "solo" | "illustrated" | "legacy";
  visualPressedActions?: ReadonlySet<string>;
  playerActive?: boolean;
  transparencyPreferenceKey?: string;
  controlLabelMode?: ControlLabelMode;
  gameBoyControlLayout?: GameBoyControlLayout;
  gameBoyControlLayoutEditing?: boolean;
  onGameBoyControlLayoutChange?: (orientation: "portrait" | "landscape", id: GameBoyControlId, next: { dx: number; dy: number; scale: number }) => void;
};

function DeviceButton({
  action,
  binding,
  onInput,
  variant,
  children,
  visuallyPressed = false,
  labelMode = "both",
}: {
  action: { id: string; label: string };
  binding?: string;
  onInput: (action: string, pressed: boolean, source?: string) => void;
  variant: string;
  children?: ReactNode;
  visuallyPressed?: boolean;
  labelMode?: ControlLabelMode;
}) {
  const activePointers = useRef(new Set<number>());
  const [pressed, setPressed] = useState(false);
  const name = binding ? keyLabel(binding) : "";
  const badgeName = binding?.startsWith("Numpad") ? `N${binding.slice(6)}` : name;
  const sourceForPointer = (pointerId: number) => `pointer:${action.id}:${pointerId}`;

  function release(event: React.PointerEvent<HTMLButtonElement>) {
    if (!activePointers.current.delete(event.pointerId)) return;
    setPressed(activePointers.current.size > 0);
    onInput(action.id, false, sourceForPointer(event.pointerId));
  }

  useEffect(() => () => {
    for (const pointerId of activePointers.current) onInput(action.id, false, `pointer:${action.id}:${pointerId}`);
    activePointers.current.clear();
  }, [action.id, onInput]);

  return (
    <span className={`${styles.controlWrap} ${styles[`wrap_${variant}`]}`}>
      <button
        aria-label={`${action.label}${name ? `, keyboard ${name}` : ""}`}
        aria-pressed={pressed || visuallyPressed}
        className={`${styles.button} ${styles[`button_${variant}`] ?? ""} ${variant === "photoButton" ? styles.photoButton : ""}`}
        data-control-action={action.id}
        data-label-mode={labelMode}
        data-pressed={pressed || visuallyPressed ? "true" : "false"}
        onClick={(event) => {
          if (event.detail === 0) {
            onInput(action.id, true, `assistive:${action.id}`);
            onInput(action.id, false, `assistive:${action.id}`);
          }
        }}
        onContextMenu={(event) => event.preventDefault()}
        onLostPointerCapture={release}
        onPointerCancel={release}
        onPointerDown={(event) => {
          event.preventDefault();
          if (activePointers.current.has(event.pointerId)) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          activePointers.current.add(event.pointerId);
          setPressed(true);
          onInput(action.id, true, sourceForPointer(event.pointerId));
        }}
        onPointerUp={release}
        title={`${action.label}${name ? ` Â· ${name}` : ""}`}
        type="button"
      >
        <span className={styles.buttonPrint}>{children ?? action.label}</span>
        {binding && <span aria-hidden="true" className={styles.assignedKey}>{badgeName}</span>}
      </button>
      {binding && <kbd aria-hidden="true" className={styles.keyBadge} title={name}>{badgeName}</kbd>}
    </span>
  );
}

function LegacyDPad({ bindings, onInput }: { bindings: Record<string, string>; onInput: Props["onAction"] }) {
  const directions = [
    { id: "up", glyph: "â–²", className: styles.dpadUp },
    { id: "right", glyph: "â–¶", className: styles.dpadRight },
    { id: "down", glyph: "â–¼", className: styles.dpadDown },
    { id: "left", glyph: "â—€", className: styles.dpadLeft },
  ];
  return (
    <div aria-label="Directional pad" className={styles.dpad}>
      {directions.map(({ id, glyph, className }) => (
        <span className={`${styles.dpadArm} ${className}`} key={id}>
          <DeviceButton action={{ id, label: `Move ${id}` }} binding={bindings[id]} onInput={onInput} variant="dpad">{glyph}</DeviceButton>
        </span>
      ))}
    </div>
  );
}

function ArrowGlyph({ direction }: { direction: string }) {
  const rotation = direction === "right" ? 90 : direction === "down" ? 180 : direction === "left" ? 270 : 0;
  return <svg aria-hidden="true" className={styles.directionalArrow} viewBox="0 0 24 24">
    <path d="M12 19V5m-7 7 7-7 7 7" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.6" transform={`rotate(${rotation} 12 12)`} />
  </svg>;
}

function DirectionalPad({ bindings, onInput, variant = "modern", pressed = new Set<string>(), labelMode = "both" }: { bindings: Record<string, string>; onInput: Props["onAction"]; variant?: "modern" | "transparent" | "classic" | "touch"; pressed?: ReadonlySet<string>; labelMode?: ControlLabelMode }) {
  const pointers = useRef(new Map<number, Set<string>>());
  const reliefId = `pixzer-dpad-${useId().replaceAll(":", "")}`;
  const className = variant === "modern" ? styles.directionalModern : variant === "transparent" ? styles.directionalTransparent : variant === "classic" ? styles.directionalPhoto : styles.directionalTouch;
  const directionLabels: Record<string, string> = { up: "↑", right: "→", down: "↓", left: "←" };
  const tilt = (["up", "right", "down", "left"] as const).filter((id) => pressed.has(id)).join("-") || "neutral";
  const reliefOffsets: Record<string, [number, number]> = {
    up: [0, 3], right: [-3, 0], down: [0, -3], left: [3, 0],
    "up-right": [-3, 3], "right-down": [-3, -3], "down-left": [3, -3], "up-left": [3, 3],
    "up-down": [0, 2], "right-left": [-2, 0],
  };
  const relief = reliefOffsets[tilt] ? `url(#${reliefId}-${tilt}) brightness(.8) contrast(1.12)` : undefined;
  function update(event: React.PointerEvent<HTMLDivElement>, release = false) {
    const prior = pointers.current.get(event.pointerId);
    if (!prior) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const next = release ? new Set<string>() : new Set(dpadActionsAt(event.clientX - bounds.left, event.clientY - bounds.top, bounds.width, bounds.height));
    const sourceFor = (action: string) => `touch:dpad:${event.pointerId}:${action}`;
    for (const action of prior) if (!next.has(action)) onInput(action, false, sourceFor(action));
    for (const action of next) if (!prior.has(action)) onInput(action, true, sourceFor(action));
    if (next.size === 0) pointers.current.delete(event.pointerId);
    else pointers.current.set(event.pointerId, next);
  }
  function releaseAll() {
    for (const [pointerId, actions] of pointers.current) for (const action of actions) onInput(action, false, `touch:dpad:${pointerId}:${action}`);
    pointers.current.clear();
  }
  return <div
    aria-label="Directional pad, eight directions"
    className={`${styles.directionalPad} ${className}`}
    data-directional-pad={variant}
    data-label-mode={labelMode}
    data-tilt={tilt}
    onContextMenu={(event) => event.preventDefault()}
    onLostPointerCapture={(event) => update(event, true)}
    onPointerCancel={(event) => update(event, true)}
    onPointerDown={(event) => { event.preventDefault(); if (pointers.current.has(event.pointerId)) return; event.currentTarget.setPointerCapture(event.pointerId); pointers.current.set(event.pointerId, new Set()); update(event); }}
    onPointerMove={(event) => update(event)}
    onPointerUp={(event) => update(event, true)}
    onBlur={releaseAll}
    role="group"
    style={{ touchAction: "none" }}
  >
    <span aria-hidden="true" className={styles.directionalArtwork} data-tilt={tilt}>
    <svg className={styles.directionalCross} style={relief ? { filter: relief } : undefined} viewBox="0 0 100 100">
      <defs>
        {Object.entries(reliefOffsets).map(([name, [dx, dy]]) => <filter colorInterpolationFilters="sRGB" height="110%" id={`${reliefId}-${name}`} key={name} width="110%" x="-5%" y="-5%">
          <feOffset dx={dx} dy={dy} in="SourceAlpha" result="shiftedSilhouette" />
          <feComposite in="SourceAlpha" in2="shiftedSilhouette" operator="out" result="edgeShade" />
          <feGaussianBlur in="edgeShade" result="softEdgeShade" stdDeviation="2.6" />
          <feComposite in="softEdgeShade" in2="SourceAlpha" operator="in" result="insideSilhouette" />
          <feFlood floodColor="#000000" floodOpacity=".78" result="shadeColor" />
          <feComposite in="shadeColor" in2="insideSilhouette" operator="in" result="innerShade" />
          <feComposite in="innerShade" in2="SourceGraphic" operator="over" result="shadedFace" />
          <feComposite in="shiftedSilhouette" in2="SourceAlpha" operator="out" result="edgeLight" />
          <feGaussianBlur in="edgeLight" result="softEdgeLight" stdDeviation="2.2" />
          <feComposite in="softEdgeLight" in2="SourceAlpha" operator="in" result="insideLight" />
          <feFlood floodColor="#ffffff" floodOpacity=".58" result="lightColor" />
          <feComposite in="lightColor" in2="insideLight" operator="in" result="innerLight" />
          <feComposite in="innerLight" in2="shadedFace" operator="over" />
        </filter>)}
      </defs>
      <path d="M39 3h22q4 0 4 4v27h27q4 0 4 4v22q0 4-4 4H65v27q0 4-4 4H39q-4 0-4-4V64H8q-4 0-4-4V38q0-4 4-4h27V7q0-4 4-4Z" />
    </svg>
    {[ ["up", styles.directionalUp], ["right", styles.directionalRight], ["down", styles.directionalDown], ["left", styles.directionalLeft] ].map(([id, position]) => {
      const assignedKey = keyLabel(bindings[id] ?? "");
      const secondaryKey = labelMode === "keys" ? assignedKey : labelMode === "both" && assignedKey !== directionLabels[id] ? assignedKey : null;
      return <span aria-hidden="true" className={`${styles.directionalArm} ${position}`} data-pressed={pressed.has(id)} key={id}>
        <span className={styles.directionalGlyph}><ArrowGlyph direction={id} /></span>
        {secondaryKey && <kbd className={styles.directionalKey}>{secondaryKey}</kbd>}
      </span>;
    })}
    <span aria-hidden="true" className={styles.directionalCenter} />
    </span>
  </div>;
}

function ActionButton({ id, actions, bindings, onInput, variant, labelMode = "both", visuallyPressed = false }: {
  id: string;
  actions: Action[];
  bindings: Record<string, string>;
  onInput: Props["onAction"];
  variant: string;
  labelMode?: ControlLabelMode;
  visuallyPressed?: boolean;
}) {
  const action = actions.find((item) => item.id === id);
  if (!action) return null;
  return <DeviceButton action={action} binding={bindings[id]} onInput={onInput} variant={variant} visuallyPressed={visuallyPressed} labelMode={labelMode}>{id.toUpperCase()}</DeviceButton>;
}

function Shoulder({ id, actions, bindings, onInput }: Omit<Parameters<typeof ActionButton>[0], "variant">) {
  return <ActionButton id={id} actions={actions} bindings={bindings} onInput={onInput} variant="shoulder" />;
}

function Speaker({ count = 9 }: { count?: number }) {
  return <div aria-hidden="true" className={styles.speaker}>{Array.from({ length: count }, (_, index) => <i key={index} />)}</div>;
}

function AnalogStick({ bindings, onInput }: { bindings: Record<string, string>; onInput: Props["onAnalog"] }) {
  const pointerRef = useRef<number | null>(null);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  function move(event: React.PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, (event.clientX - (bounds.left + bounds.width / 2)) / (bounds.width / 2)));
    const y = Math.max(-1, Math.min(1, (event.clientY - (bounds.top + bounds.height / 2)) / (bounds.height / 2)));
    setPosition({ x, y });
    onInput(x >= 0 ? 16 : 17, Math.round(Math.abs(x) * 0x7fff));
    onInput(y >= 0 ? 18 : 19, Math.round(Math.abs(y) * 0x7fff));
  }
  function release() {
    pointerRef.current = null;
    setPosition({ x: 0, y: 0 });
    for (const index of [16, 17, 18, 19]) onInput(index, 0);
  }
  const axisKeys = ["stickUp", "stickLeft", "stickDown", "stickRight"].map((key) => keyLabel(bindings[key] ?? "")).join(" Â· ");
  return (
    <div
      aria-label="Nintendo 64 analog stick"
      className={styles.analogBase}
      onLostPointerCapture={release}
      onPointerCancel={(event) => { if (pointerRef.current === event.pointerId) release(); }}
      onPointerDown={(event) => { event.preventDefault(); pointerRef.current = event.pointerId; event.currentTarget.setPointerCapture(event.pointerId); move(event); }}
      onPointerMove={(event) => { if (pointerRef.current === event.pointerId) move(event); }}
      onPointerUp={(event) => { if (pointerRef.current === event.pointerId) release(); }}
      role="group"
      style={{ touchAction: "none" }}
    >
      <span className={styles.analogBall} style={{ transform: `translate(calc(-50% + ${position.x * 31}px), calc(-50% + ${position.y * 31}px))` }} />
      <span className={styles.axisKey}>{axisKeys}</span>
    </div>
  );
}

function CButtons({ actions, bindings, onInput }: { actions: Action[]; bindings: Record<string, string>; onInput: Props["onAction"] }) {
  return <div className={styles.cButtons}>{[["", "cUp", ""], ["cLeft", "", "cRight"], ["", "cDown", ""]].flatMap((row, ri) => row.map((id, ci) => {
    if (!id) return <span aria-hidden="true" key={`${ri}-${ci}`} />;
    const action = actions.find((item) => item.id === id);
    if (!action) return <span aria-hidden="true" key={id} />;
    const glyph = { cUp: "Câ–²", cDown: "Câ–¼", cLeft: "Câ—€", cRight: "Câ–¶" }[id];
    return <DeviceButton action={action} binding={bindings[id]} key={id} onInput={onInput} variant="cButton">{glyph}</DeviceButton>;
  }))}</div>;
}

const PALETTES: Record<ConsoleId, Record<string, { body: string; highlight: string; shadow: string }>> = {
  gb: { classic: { body: "#c5c2b8", highlight: "#e5e2d8", shadow: "#827f77" }, yellow: { body: "#e3d65b", highlight: "#f4e984", shadow: "#a19639" }, teal: { body: "#4bb9ae", highlight: "#8bdbcf", shadow: "#247e78" }, red: { body: "#ba5352", highlight: "#e48a79", shadow: "#793d43" } },
  gbc: { teal: { body: "#4cb5ae", highlight: "#89d8cf", shadow: "#247a78" }, berry: { body: "#b44d87", highlight: "#e38db3", shadow: "#6e2c5a" }, grape: { body: "#6355a3", highlight: "#9b8dcc", shadow: "#3a306f" }, kiwi: { body: "#8cb941", highlight: "#bad86b", shadow: "#597d2e" } },
  gba: { indigo: { body: "#444b83", highlight: "#777eb4", shadow: "#282d5d" }, arctic: { body: "#deded8", highlight: "#f9f8f1", shadow: "#aaa9a1" }, fuchsia: { body: "#ae4e79", highlight: "#e589ab", shadow: "#713150" }, glacier: { body: "#74b5c5", highlight: "#a8dbe2", shadow: "#447a91" } },
  nds: { silver: { body: "#c7c9c8", highlight: "#f3f4f2", shadow: "#85898a" }, "electric-blue": { body: "#3e73bd", highlight: "#80a8e2", shadow: "#244a83" }, graphite: { body: "#555960", highlight: "#858b92", shadow: "#33363a" }, pink: { body: "#db9eac", highlight: "#f3cbd1", shadow: "#a66c7d" } },
  n64: { gray: { body: "#b6b7b4", highlight: "#e3e3df", shadow: "#777875" }, "atomic-purple": { body: "#775e8c", highlight: "#ac91c1", shadow: "#503d65" }, "jungle-green": { body: "#598661", highlight: "#8bb68f", shadow: "#38583f" }, "fire-orange": { body: "#bd6541", highlight: "#e39665", shadow: "#784329" } },
};

function ClassicGameBoyVector({ portrait, playerActive }: { portrait: boolean; playerActive: boolean }) {
  if (portrait) return <>
    <svg aria-hidden="true" className={styles.classicVectorArt} viewBox="0 0 2107 3614">
      <rect x="28" y="28" width="2051" height="3558" rx="148" fill="#000" opacity=".10"/>
      <rect x="20" y="16" width="2067" height="3578" rx="152" fill="var(--photo-case-color)" stroke="#ffffff" strokeOpacity=".28" strokeWidth="10"/>
      <rect x="78" y="70" width="1951" height="3470" rx="124" fill="none" stroke="#101216" strokeOpacity=".14" strokeWidth="8"/>
      <rect x="62" y="158" width="1983" height="1402" rx="75" fill="#24282d" stroke="#111317" strokeWidth="20"/>
      <rect x="88" y="184" width="1931" height="1350" rx="48" fill="#343a40" stroke="#747a7e" strokeOpacity=".38" strokeWidth="8"/>
      <circle cx="302" cy="845" r="33" fill="#393d41" stroke="#202327" strokeWidth="8"/>
      <g fill="#51565a" opacity=".8">{Array.from({ length: 16 }, (_, index) => <circle cx={1405 + (index % 4) * 54} cy={3212 + Math.floor(index / 4) * 54} r="13" key={index}/>)}</g>
      <path d="M150 3380h1807" stroke="#ffffff" strokeOpacity=".13" strokeWidth="8"/>
    </svg>
    <span aria-hidden="true" className={`${styles.photoPowerLed} ${playerActive ? styles.photoPowerLedOn : ""}`} style={normalizedRectStyle(GAME_BOY_DMG01_GEOMETRY.powerLed)} />
  </>;
  return <>
    <svg aria-hidden="true" className={styles.classicVectorArt} viewBox="0 0 900 416">
      <rect x="8" y="9" width="884" height="398" rx="75" fill="#000" opacity=".10"/>
      <rect x="5" y="5" width="884" height="398" rx="72" fill="var(--photo-case-color)" stroke="#ffffff" strokeOpacity=".28" strokeWidth="4"/>
      <rect x="241" y="17" width="418" height="382" rx="31" fill="#24282d" stroke="#111317" strokeWidth="8"/>
      <rect x="253" y="29" width="394" height="358" rx="22" fill="#343a40" stroke="#747a7e" strokeOpacity=".38" strokeWidth="4"/>
      <circle cx="74" cy="68" r="11" fill="#393d41" stroke="#202327" strokeWidth="3"/>
    </svg>
    <span aria-hidden="true" className={`${styles.photoPowerLed} ${playerActive ? styles.photoPowerLedOn : ""}`} style={{ left: "7.67%", top: "15.14%", width: "1.11%", height: "2.4%" }} />
  </>;
}

function GameBoySkin({ consoleId, mode, portrait, layoutProfile, shellColor, screen, actions, bindings, onAction, playerActive, pressed, touchOpen, preferenceKey, labelMode, controlLayout, controlLayoutEditing = false, onControlLayoutChange }: {
  consoleId: "gb" | "gbc";
  mode: "modern" | "classic" | "transparent" | "solo";
  portrait: boolean;
  layoutProfile: "mobilePortrait" | "mobileLandscape" | "tablet" | "desktop";
  shellColor: string;
  screen: ReactNode;
  actions: Action[];
  bindings: Record<string, string>;
  onAction: Props["onAction"];
  playerActive: boolean;
  pressed: ReadonlySet<string>;
  touchOpen: boolean;
  preferenceKey?: string;
  labelMode: ControlLabelMode;
  controlLayout?: GameBoyControlLayout;
  controlLayoutEditing?: boolean;
  onControlLayoutChange?: (orientation: "portrait" | "landscape", id: GameBoyControlId, next: { dx: number; dy: number; scale: number }) => void;
}) {
  const transparentPreference = useSyncExternalStore(subscribeControlPreferences, () => {
    try { return preferenceKey ? window.localStorage.getItem(preferenceKey) ?? "" : ""; } catch { return ""; }
  }, () => "");
  let opacity = 0.68;
  let controlsVisible = true;
  try {
    const stored: unknown = JSON.parse(transparentPreference || "null");
    if (isRecord(stored)) {
      if (typeof stored.opacity === "number" && Number.isFinite(stored.opacity)) opacity = Math.max(0.2, Math.min(1, stored.opacity));
      if (typeof stored.visible === "boolean") controlsVisible = stored.visible;
    }
  } catch {
    // Keep safe defaults for malformed local preferences.
  }
  const layout = PIXZER_GB_MODERN_SKIN.viewports?.[layoutProfile] ?? PIXZER_GB_MODERN_SKIN.orientations[portrait ? "portrait" : "landscape"]!;
  const orientation = portrait ? "portrait" : "landscape";
  const layoutShiftY = 36 / layout.reference.height;
  const dpadHeight = layout.dpad.visual.width * layout.reference.width / layout.reference.height;
  const dpadTop = layout.dpad.visual.top + layoutShiftY + (portrait ? 0 : (layout.dpad.visual.height - dpadHeight) / 2);
  const baseControlRects: Record<GameBoyControlId, GameBoyControlRect> = {
    dpad: { ...layout.dpad.visual, top: dpadTop, height: dpadHeight },
    a: { ...layout.controls.a.visual, top: layout.controls.a.visual.top + layoutShiftY },
    b: { ...layout.controls.b.visual, top: layout.controls.b.visual.top + layoutShiftY },
    start: { ...layout.controls.start.visual, top: layout.controls.start.visual.top + layoutShiftY },
    select: { ...layout.controls.select.visual, top: layout.controls.select.visual.top + layoutShiftY },
  };
  const fallbackLayout = defaultGameBoyControlLayout();
  const adjustments = controlLayout?.[orientation] ?? fallbackLayout[orientation];
  const [modernReferenceRects, setModernReferenceRects] = useState<Record<GameBoyControlId, GameBoyControlRect> | null>(null);
  const [stageHeight, setStageHeight] = useState<number | null>(null);
  const [screenGuardRect, setScreenGuardRect] = useState<GameBoyControlRect | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const screenElement = screenRef.current;
    if (!stage || !screenElement) return;
    const measure = () => {
      const stageBounds = stage.getBoundingClientRect();
      const screenBounds = screenElement.getBoundingClientRect();
      if (!stageBounds.width || !stageBounds.height) return;
      setStageHeight(stageBounds.height);
      setScreenGuardRect({
        left: (screenBounds.left - stageBounds.left) / stageBounds.width,
        top: (screenBounds.top - stageBounds.top) / stageBounds.height,
        width: screenBounds.width / stageBounds.width,
        height: screenBounds.height / stageBounds.height,
      });
      const measured = Object.fromEntries((["dpad", "a", "b", "start", "select"] as const).map((id) => {
        const element = stage.querySelector<HTMLElement>(`[data-control-reference="${id}"]`);
        if (!element) {
          const fallback = id === "dpad" ? layout.dpad.visual : layout.controls[id].visual;
          return [id, { ...fallback, top: fallback.top + 36 / layout.reference.height }];
        }
        const bounds = element.getBoundingClientRect();
        return [id, {
          left: (bounds.left - stageBounds.left) / stageBounds.width,
          top: (bounds.top - stageBounds.top) / stageBounds.height,
          width: bounds.width / stageBounds.width,
          height: bounds.height / stageBounds.height,
        }];
      }));
      setModernReferenceRects(measured as Record<GameBoyControlId, GameBoyControlRect>);
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(stage);
    observer?.observe(screenElement);
    window.addEventListener("resize", measure, { passive: true });
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); };
  }, [layout, layoutProfile, mode]);
  const measuredShift = 36 / (stageHeight ?? layout.reference.height);
  const referenceBase = modernReferenceRects ?? baseControlRects;
  const sharedBaseControlRects = Object.fromEntries((["dpad", "a", "b", "start", "select"] as const).map((id) => [id, {
    ...referenceBase[id],
    top: referenceBase[id].top + measuredShift,
  }])) as Record<GameBoyControlId, GameBoyControlRect>;
  const candidateRects = adjustGameBoyControlRects(sharedBaseControlRects, adjustments);
  const controlRects = isValidGameBoyControlRects(candidateRects, screenGuardRect)
    ? candidateRects
    : sharedBaseControlRects;
  const layoutEditingRef = useRef<{ id: GameBoyControlId; pointerId: number; mode: "move" | "resize"; x: number; y: number; adjustment: { dx: number; dy: number; scale: number } } | null>(null);
  const beginLayoutPointer = (event: React.PointerEvent<HTMLButtonElement>, id: GameBoyControlId, pointerMode: "move" | "resize") => {
    if (!controlLayoutEditing || !onControlLayoutChange) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    layoutEditingRef.current = {
      id,
      pointerId: event.pointerId,
      mode: pointerMode,
      x: event.clientX,
      y: event.clientY,
      adjustment: { ...adjustments[id] },
    };
  };
  const moveLayoutPointer = (event: React.PointerEvent<HTMLButtonElement>) => {
    const active = layoutEditingRef.current;
    const stage = stageRef.current;
    if (!active || active.pointerId !== event.pointerId || !stage || !onControlLayoutChange) return;
    const bounds = stage.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const dx = (event.clientX - active.x) / bounds.width;
    const dy = (event.clientY - active.y) / bounds.height;
    const next = active.mode === "move"
      ? { ...active.adjustment, dx: active.adjustment.dx + dx, dy: active.adjustment.dy + dy }
      : { ...active.adjustment, scale: Math.max(0.72, Math.min(1.32, active.adjustment.scale + dx * 1.7)) };
    const nextAdjustments = { ...adjustments, [active.id]: next };
    const nextRects = adjustGameBoyControlRects(sharedBaseControlRects, nextAdjustments);
    if (isValidGameBoyControlRects(nextRects, screenGuardRect)) {
      onControlLayoutChange(orientation, active.id, next);
      active.x = event.clientX;
      active.y = event.clientY;
      active.adjustment = next;
    }
  };
  const endLayoutPointer = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (layoutEditingRef.current?.pointerId !== event.pointerId) return;
    layoutEditingRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const action = (id: string) => actions.find((item) => item.id === id);
  const modernAction = (id: GameBoyControlId) => {
    const item = action(id);
    if (!item || id === "dpad") return null;
    const variant = id === "a" || id === "b" ? "modernFace" : "modernUtility";
    return <span className={styles.sharedSkinControl} data-control-action={id} data-layout-control={id} key={id} style={normalizedRectStyle(controlRects[id])}>
      <DeviceButton action={item} binding={bindings[id]} onInput={onAction} variant={variant} visuallyPressed={pressed.has(id)} labelMode={labelMode}>{id.toUpperCase()}</DeviceButton>
    </span>;
  };
  const modernReferenceAction = (id: Exclude<GameBoyControlId, "dpad">) => {
    const item = action(id);
    if (!item) return null;
    const rect = layout.controls[id].visual;
    const variant = id === "a" || id === "b" ? "modernFace" : "modernUtility";
    return <span className={`${styles.modernVisual} ${id === "a" || id === "b" ? styles.modernFacePosition : styles.modernUtilityPosition}`} data-control-action={id} data-control-reference={id} key={id} style={{ left: `${rect.left * 100}%`, top: `${rect.top * 100}%` }}><DeviceButton action={item} binding={bindings[id]} onInput={onAction} variant={variant} visuallyPressed={false} labelMode="none">{id.toUpperCase()}</DeviceButton></span>;
  };
  const rootClass = mode === "solo"
    ? `${styles.device} ${styles.photoDmg} ${styles.photoDmgSolo}`
    : `${styles.modernDevice} ${mode === "classic" ? styles.photoClassicSkin : ""} ${mode === "transparent" ? styles.transparentSkin : ""}`;
  const screenClass = mode === "solo" ? styles.photoScreen : styles.modernDisplayFrame;
  const modernScreenStyle = layoutProfile === "mobilePortrait"
        ? { left: "4%", top: "5%", width: "min(92vw, calc(48dvh * 10 / 9))", height: "auto", transform: "none" }
        : layoutProfile === "tablet" && portrait
          ? { left: "50%", top: "5%", width: "min(76vw, calc(54dvh * 10 / 9))", height: "auto", transform: "translateX(-50%)" }
          : layoutProfile === "mobileLandscape"
            ? { left: "50%", top: "50%", width: "min(48vw, calc(80dvh * 10 / 9))", height: "auto", transform: "translate(-50%, -50%)" }
            : layoutProfile === "tablet"
              ? { left: "50%", top: "50%", width: "min(52vw, calc(80dvh * 10 / 9))", height: "auto", transform: "translate(-50%, -50%)" }
              : { left: "50%", top: "50%", width: "min(49vw, calc(80dvh * 10 / 9))", height: "auto", transform: "translate(-50%, -50%)" };
  const screenStyle = mode === "solo" ? undefined : modernScreenStyle;
  const consolePalette = PALETTES[consoleId];
  const fallbackPalette = consolePalette[Object.keys(consolePalette)[0]];
  const selectedPalette = consolePalette[shellColor] ?? fallbackPalette;
  const modernCase = consoleId === "gb"
    ? shellColor === "classic" ? "#252a32" : PALETTES.gb[shellColor]?.body ?? PALETTES.gb.classic.body
    : selectedPalette.body;
  const modernAccent = consoleId === "gb"
    ? shellColor === "yellow" ? "#d5be42" : shellColor === "teal" ? "#45b7ad" : shellColor === "classic" ? "#e14b50" : "#d85a64"
    : selectedPalette.highlight;
  const rootStyle: React.CSSProperties = mode === "solo"
    ? { "--photo-case-color": consoleId === "gb" ? PALETTES.gb[shellColor]?.body ?? PALETTES.gb.classic.body : selectedPalette.body, aspectRatio: "auto" } as React.CSSProperties
    : { "--modern-case": modernCase, "--modern-accent": modernAccent, "--photo-case-color": selectedPalette.body } as React.CSSProperties;
  const editableControls = mode !== "solo" || touchOpen;
  return <>
    <div className={rootClass} data-console-shell={mode === "solo" ? "solo" : consoleId} data-shell-color={shellColor} data-visual-mode={mode} data-skin={mode === "modern" ? PIXZER_GB_MODERN_SKIN.id : undefined} data-skin-layout={layoutProfile} data-skin-orientation={portrait ? "portrait" : "landscape"} style={rootStyle}>
      <div className={styles.skinStage} data-skin-stage={mode} data-skin-layout={layoutProfile} data-skin-orientation={portrait ? "portrait" : "landscape"} ref={stageRef}>
      {mode === "classic" && <ClassicGameBoyVector portrait={portrait} playerActive={playerActive} />}
      <div className={screenClass} data-console-screen={consoleId} ref={screenRef} style={screenStyle}>{screen}</div>
      <div aria-hidden="true" className={`${styles.modernDevice} ${styles.controlLayoutReference}`} data-skin-layout={layoutProfile} data-skin-orientation={portrait ? "portrait" : "landscape"}>
        <div className={`${styles.gbSkinControls} ${styles.modernControls}`}>
          <span className={styles.modernDpadPosition} data-control-reference="dpad" style={{ left: `${layout.dpad.visual.left * 100}%`, top: `${layout.dpad.visual.top * 100}%` }}><DirectionalPad bindings={bindings} onInput={onAction} variant="modern" labelMode="none" /></span>
          <div className={styles.modernActionButtons}>{(["b", "a", "select", "start"] as const).map(modernReferenceAction)}</div>
        </div>
      </div>
      <div className={`${styles.gbSkinControls} ${mode === "transparent" ? styles.transparentOverlay : mode === "solo" ? "" : styles.modernControls}`} aria-label="Game Boy controls" data-controls-visible={mode !== "solo" && !controlsVisible ? "false" : "true"} style={{ ...(mode === "transparent" ? { opacity } : {}), pointerEvents: controlLayoutEditing ? "none" : undefined }}>
        {editableControls && <>
          <span className={styles.sharedSkinControl} data-control-action="dpad" data-layout-control="dpad" style={normalizedRectStyle(controlRects.dpad)}>
            <DirectionalPad bindings={bindings} onInput={onAction} pressed={pressed} variant={mode === "classic" ? "classic" : "modern"} labelMode={labelMode}/>
          </span>
          {["b", "a", "select", "start"].map((id) => modernAction(id as GameBoyControlId))}
        </>}
      </div>
      {controlLayoutEditing && editableControls && <div aria-label="Customize control positions" className={styles.controlLayoutEditorLayer} data-testid="control-layout-editor-layer">
        {(["dpad", "a", "b", "start", "select"] as const).map((id) => <button
          aria-label={`Move or resize ${id === "dpad" ? "D-pad" : id.toUpperCase()}`}
          className={styles.controlLayoutEditorHandle}
          data-control-layout-handle={id}
          key={id}
          onPointerCancel={endLayoutPointer}
          onPointerDown={(event) => beginLayoutPointer(event, id, event.target instanceof Element && event.target.closest("[data-resize-handle]") ? "resize" : "move")}
          onPointerMove={moveLayoutPointer}
          onPointerUp={endLayoutPointer}
          style={normalizedRectStyle(controlRects[id])}
          type="button"
        >
          <span className={styles.controlLayoutEditorLabel}>{id === "dpad" ? "D-pad" : id.toUpperCase()}</span>
          <span aria-hidden="true" className={styles.controlLayoutResizeHandle} data-resize-handle="true">↘</span>
        </button>)}
      </div>}
      </div>
    </div>
  </>;
}

export function ConsoleHardware({ consoleId, shellColor, solo, touchOpen = false, screen, actions, bindings, onAction, onAnalog, visualMode = "legacy", visualPressedActions = new Set<string>(), playerActive = false, transparencyPreferenceKey, controlLabelMode = "both", gameBoyControlLayout, gameBoyControlLayoutEditing = false, onGameBoyControlLayoutChange }: Props) {
  const [viewportLayout, setViewportLayout] = useState<"mobilePortrait" | "mobileLandscape" | "tablet" | "desktop">("mobilePortrait");
  useEffect(() => {
    const update = () => {
      const width = window.innerWidth;
      const portrait = window.innerHeight >= window.innerWidth;
      const phoneLandscape = !portrait && width < 1200 && width / window.innerHeight >= 1.8;
      setViewportLayout(width >= 1200 ? "desktop" : phoneLandscape ? "mobileLandscape" : width >= 600 ? "tablet" : portrait ? "mobilePortrait" : "mobileLandscape");
    };
    update();
    window.addEventListener("resize", update, { passive: true });
    return () => window.removeEventListener("resize", update);
  }, []);
  const palette = PALETTES[consoleId][shellColor] ?? PALETTES[consoleId][Object.keys(PALETTES[consoleId])[0]];
  const cssVars = { "--device-body": palette.body, "--device-highlight": palette.highlight, "--device-shadow": palette.shadow } as React.CSSProperties;
  const button = (id: string, variant: string) => <ActionButton id={id} actions={actions} bindings={bindings} onInput={onAction} variant={variant} key={id} />;
  const shellProps = {
    className: `${styles.device} ${styles[`device_${consoleId}`]} ${solo ? styles.solo : ""}`,
    "data-console-shell": solo ? "solo" : consoleId,
    "data-shell-color": shellColor,
    style: cssVars,
  };

  if (consoleId === "gb" || consoleId === "gbc") {
    const mode: "modern" | "classic" | "transparent" | "solo" = visualMode === "solo" ? "solo" : visualMode === "classic" ? "classic" : visualMode === "transparent" ? "transparent" : "modern";
    const portraitLayout = viewportLayout === "mobilePortrait" || (viewportLayout === "tablet" && typeof window !== "undefined" && window.innerHeight >= window.innerWidth);
    return <GameBoySkin consoleId={consoleId} mode={mode} portrait={portraitLayout} layoutProfile={viewportLayout} shellColor={shellColor} screen={screen} actions={actions} bindings={bindings} onAction={onAction} playerActive={playerActive} pressed={visualPressedActions} touchOpen={touchOpen} preferenceKey={transparencyPreferenceKey} labelMode={controlLabelMode} controlLayout={gameBoyControlLayout} controlLayoutEditing={gameBoyControlLayoutEditing} onControlLayoutChange={onGameBoyControlLayoutChange} />;
  }

  if (consoleId === "n64") {
    return (
      <>
      <div {...shellProps}>
        <div className={styles.n64Screen} data-console-screen={consoleId}>{screen}</div>
        {!solo && <div className={styles.n64Controller}>
          <Nintendo64ControllerArtwork />
          <div className={styles.n64Left}><LegacyDPad bindings={bindings} onInput={onAction} /></div>
          <span className={styles.n64Stick}>{<AnalogStick bindings={bindings} onInput={onAnalog} />}</span>
          <span className={styles.n64Start}>{button("start", "start")}</span>
          <span className={styles.n64FaceA}>{button("a", "n64A")}</span>
          <span className={styles.n64FaceB}>{button("b", "n64B")}</span>
          <span className={styles.n64C}>{<CButtons actions={actions} bindings={bindings} onInput={onAction} />}</span>
          <span className={styles.n64L}>{button("l", "trigger")}</span><span className={styles.n64R}>{button("r", "trigger")}</span>
          <span className={styles.n64Z}>{button("z", "trigger")}</span>
        </div>}
      </div>
      {solo && touchOpen && <div className={styles.touchPanel} aria-label="Touch controls"><LegacyDPad bindings={bindings} onInput={onAction}/><div className={styles.touchActions}>{["b", "a", "z", "start", "l", "r"].map((id) => <ActionButton id={id} actions={actions} bindings={bindings} onInput={onAction} variant={id === "start" ? "start" : id === "z" || id === "l" || id === "r" ? "trigger" : id === "a" ? "n64A" : "n64B"} key={id}/>)}</div><AnalogStick bindings={bindings} onInput={onAnalog}/><CButtons actions={actions} bindings={bindings} onInput={onAction}/></div>}
      </>
    );
  }

  return (
    <>
    <div {...shellProps}>
      {!solo && <ConsoleArtwork consoleId={consoleId} />}
      {(consoleId === "gba" || consoleId === "nds") && <div className={styles.brand}>{consoleId === "gba" ? "pixzer" : "pixzer Â· player"}</div>}
      <div className={styles.screenBezel} data-console-screen={consoleId}>
        <div className={`${styles.screenContent} ${consoleId === "nds" ? styles.dsScreen : consoleId === "gba" ? styles.gbaScreen : ""}`}>{screen}</div>
      </div>
      {!solo && <>
        {consoleId === "gba" && <>
          <div className={styles.gbaShoulders}><Shoulder id="l" actions={actions} bindings={bindings} onInput={onAction} /><Shoulder id="r" actions={actions} bindings={bindings} onInput={onAction} /></div>
          <div className={styles.gbaDpad}><LegacyDPad bindings={bindings} onInput={onAction} /></div>
          <div className={styles.gbaFace}>{button("b", "gbaFace")}{button("a", "gbaFace")}</div>
          <div className={styles.gbaUtility}>{button("select", "utility")}{button("start", "utility")}</div>
          <Speaker count={7} />
        </>}
        {consoleId === "nds" && <>
          <div className={styles.dsHinge} />
          <div className={styles.dsSpeakers}><i /><i /></div>
          <div className={styles.dsDpad}><LegacyDPad bindings={bindings} onInput={onAction} /></div>
          <div className={styles.dsFace}>{button("y", "dsFace")}{button("x", "dsFace")}{button("b", "dsFace")}{button("a", "dsFace")}</div>
          <div className={styles.dsShoulders}><Shoulder id="l" actions={actions} bindings={bindings} onInput={onAction} /><Shoulder id="r" actions={actions} bindings={bindings} onInput={onAction} /></div>
          <div className={styles.dsUtility}>{button("select", "utility")}{button("start", "utility")}</div>
        </>}
      </>}
    </div>
    {solo && touchOpen && <div className={`${styles.touchPanel} ${styles.touchPanelPortable}`} aria-label="Touch controls">
      <LegacyDPad bindings={bindings} onInput={onAction} />
      <div className={styles.touchActions}>
        {(consoleId === "gba" ? ["b", "a", "l", "r", "select", "start"] : ["y", "x", "b", "a", "l", "r", "select", "start"]).map((id) => <ActionButton id={id} actions={actions} bindings={bindings} onInput={onAction} variant={id === "select" || id === "start" ? "utility" : id === "l" || id === "r" ? "shoulder" : consoleId === "gba" ? "gbaFace" : "dsFace"} key={id}/>)}
      </div>
      {consoleId === "gba" && <div className={styles.touchShoulders}>{["l", "r"].map((id) => <Shoulder id={id} actions={actions} bindings={bindings} onInput={onAction} key={id}/>)}</div>}
    </div>}
    </>
  );
}
