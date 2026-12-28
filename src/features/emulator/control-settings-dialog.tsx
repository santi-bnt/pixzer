"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ConsoleId } from "@/features/player/contracts";
import { keyLabel } from "@/features/emulator/input-controls.mjs";
import styles from "./control-settings-dialog.module.css";

type Action = { id: string; label: string };
type Conflict = { action: string; value: string | number; otherAction: string };
type Props = {
  consoleId: ConsoleId;
  actions: Action[];
  keyboardBindings: Record<string, string>;
  gamepadBindings: Record<string, number>;
  captureAction: string | null;
  message: string | null;
  pendingConflict: Conflict | null;
  onCapture: (action: string) => void;
  onGamepadChange: (action: string, button: number) => void;
  onResolveConflict: () => void;
  onRestoreDefaults: () => void;
  onSave: () => void;
  onCancel: () => void;
};

const GAMEPAD_BUTTONS = [
  "South / A", "East / B", "West / X", "North / Y", "L1", "R1", "L2", "R2",
  "Select / Back", "Start", "L3", "R3", "D-pad Up", "D-pad Down", "D-pad Left", "D-pad Right",
];

export function ControlSettingsDialog(props: Props) {
  const [tab, setTab] = useState<"keyboard" | "gamepad">("keyboard");
  const [portalTarget, setPortalTarget] = useState<Element | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const updateTarget = () => setPortalTarget(document.fullscreenElement ?? document.body);
    updateTarget();
    document.addEventListener("fullscreenchange", updateTarget);
    return () => document.removeEventListener("fullscreenchange", updateTarget);
  }, []);
  useEffect(() => { if (portalTarget) closeRef.current?.focus({ preventScroll: true }); }, [portalTarget]);
  if (!portalTarget) return null;

  return createPortal(
    <div className={styles.backdrop} data-control-settings-portal="true" onMouseDown={(event) => { if (event.target === event.currentTarget) props.onCancel(); }}>
      <section aria-label="Configure controls" aria-modal="true" className={styles.dialog} role="dialog">
        <header className={styles.header}>
          <div><p className={styles.eyebrow}>pixzer · {props.consoleId.toUpperCase()}</p><h2>Configure controls</h2><p className={styles.description}>Keyboard and controller inputs are applied after saving.</p></div>
          <button aria-label="Close controls" className={styles.close} onClick={props.onCancel} ref={closeRef} type="button">×</button>
        </header>
        <div aria-label="Control type" className={styles.tabs} role="tablist">
          <button aria-selected={tab === "keyboard"} className={tab === "keyboard" ? styles.activeTab : ""} onClick={() => setTab("keyboard")} role="tab" type="button">Keyboard</button>
          <button aria-selected={tab === "gamepad"} className={tab === "gamepad" ? styles.activeTab : ""} onClick={() => setTab("gamepad")} role="tab" type="button">Gamepad</button>
        </div>
        <div className={styles.content}>
          {tab === "keyboard" ? <>
            <p className={styles.help}>Select Edit, then press the key you want. A held key used for capture is never sent to the game.</p>
            <div className={styles.actionList}>
              {props.actions.map((action) => <div className={styles.actionRow} key={action.id}>
                <span className={styles.actionName}>{action.label}</span>
                <kbd className={styles.mapping}>{props.captureAction === action.id ? "Press key…" : keyLabel(props.keyboardBindings[action.id] ?? "")}</kbd>
                <button aria-pressed={props.captureAction === action.id} className={styles.editButton} onClick={() => props.onCapture(action.id)} type="button">{props.captureAction === action.id ? "Capturing" : "Edit"}</button>
              </div>)}
            </div>
          </> : <>
            <p className={styles.help}>Map each game action to a standard Gamepad API button. Analog sticks continue to control directions.</p>
            <div className={styles.actionList}>
              {props.actions.map((action) => <label className={styles.actionRow} key={action.id}>
                <span className={styles.actionName}>{action.label}</span>
                <select aria-label={`${action.label} gamepad button`} className={styles.mappingSelect} onChange={(event) => props.onGamepadChange(action.id, Number(event.currentTarget.value))} value={props.gamepadBindings[action.id] ?? -1}>
                  {GAMEPAD_BUTTONS.map((label, index) => <option key={index} value={index}>{label}</option>)}
                </select>
              </label>)}
            </div>
          </>}
          {props.message && <p className={styles.message} role="alert">{props.message}</p>}
          {props.pendingConflict && <div className={styles.conflict}>
            <p>This input is already assigned to {props.actions.find((action) => action.id === props.pendingConflict?.otherAction)?.label ?? props.pendingConflict.otherAction}.</p>
            <button className={styles.resolveButton} onClick={props.onResolveConflict} type="button">Swap assignments</button>
          </div>}
        </div>
        <footer className={styles.footer}>
          <button className={styles.restoreButton} onClick={props.onRestoreDefaults} type="button">Restore defaults</button>
          <div className={styles.footerActions}><button className={styles.cancelButton} onClick={props.onCancel} type="button">Cancel</button><button className={styles.saveButton} onClick={props.onSave} type="button">Save changes</button></div>
        </footer>
      </section>
    </div>,
    portalTarget,
  );
}
