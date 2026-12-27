import type { ConsoleId } from "@/features/player/contracts";
import styles from "./console-hardware.module.css";

type ArtworkProps = { consoleId: Exclude<ConsoleId, "n64"> };

function ShellPaint({ id }: { id: string }) {
  return <defs>
    <linearGradient id={`${id}-shell`} x1="0" y1="0" x2=".9" y2="1">
      <stop offset="0" stopColor="var(--device-highlight)" />
      <stop offset=".46" stopColor="var(--device-body)" />
      <stop offset="1" stopColor="var(--device-shadow)" />
    </linearGradient>
    <linearGradient id={`${id}-rim`} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stopColor="#fff" stopOpacity=".64" />
      <stop offset=".52" stopColor="#fff" stopOpacity=".08" />
      <stop offset="1" stopColor="#111" stopOpacity=".22" />
    </linearGradient>
    <filter id={`${id}-shadow`} x="-16%" y="-14%" width="132%" height="138%">
      <feGaussianBlur in="SourceAlpha" stdDeviation="4" />
      <feOffset dy="3" />
      <feComponentTransfer><feFuncA type="linear" slope=".2" /></feComponentTransfer>
      <feMerge><feMergeNode /><feMergeNode in="SourceGraphic" /></feMerge>
    </filter>
  </defs>;
}

function GameBoyShell() {
  return <svg aria-hidden="true" className={styles.artwork} preserveAspectRatio="none" viewBox="0 0 360 592">
    <ShellPaint id="dmg" />
    <path d="M42 4h276q37 0 38 36v464q0 84-76 84H35q-31 0-31-35V39Q4 4 42 4Z" fill="url(#dmg-shell)" filter="url(#dmg-shadow)" stroke="#77766f" strokeWidth="2" />
    <path d="M19 40Q19 18 42 18h276q22 0 22 22v452q0 75-68 75H42q-24 0-24-27Z" fill="none" opacity=".48" stroke="url(#dmg-rim)" strokeWidth="3" />
    <path d="M34 34h220m-205 9h204" fill="none" opacity=".3" stroke="#fff" strokeLinecap="round" strokeWidth="1.5" />
    <path d="M166 574h36" fill="none" opacity=".32" stroke="#77756f" strokeLinecap="round" strokeWidth="2" />
  </svg>;
}

function GameBoyColorShell() {
  return <svg aria-hidden="true" className={styles.artwork} preserveAspectRatio="none" viewBox="0 0 360 615">
    <ShellPaint id="gbc" />
    <path d="M41 5h278q34 0 36 34l-8 525q-1 38-42 45H54q-42-7-44-44L4 39Q7 5 41 5Z" fill="url(#gbc-shell)" filter="url(#gbc-shadow)" stroke="var(--device-shadow)" strokeWidth="2" />
    <path d="M20 39Q20 19 43 19h274q23 0 23 23v516q-1 31-38 38H57q-34-5-35-39Z" fill="none" opacity=".5" stroke="url(#gbc-rim)" strokeWidth="3" />
    <path d="M38 25h284" fill="none" opacity=".34" stroke="#fff" strokeLinecap="round" strokeWidth="2" />
    <path d="M32 585q148 18 296 0" fill="none" opacity=".2" stroke="#fff" strokeWidth="2" />
  </svg>;
}

function GameBoyAdvanceShell() {
  return <svg aria-hidden="true" className={styles.artwork} preserveAspectRatio="none" viewBox="0 0 700 395">
    <ShellPaint id="gba" />
    <path d="M65 15H635q42 0 49 42l12 235q2 52-42 78-41 24-89-4l-54-31q-23-13-55-13H244q-31 0-56 13l-54 31q-49 28-90 4Q0 346 4 292L16 57q3-42 49-42Z" fill="url(#gba-shell)" filter="url(#gba-shadow)" stroke="var(--device-shadow)" strokeWidth="3" />
    <path d="M34 60q0-29 35-29h562q33 0 37 31l9 229q2 36-33 57-29 17-70-7l-43-26q-33-20-73-20H244q-42 0-74 20l-44 26q-41 24-69 7-33-20-31-57Z" fill="none" opacity=".44" stroke="url(#gba-rim)" strokeWidth="3" />
    <path d="M67 26h100m365 0h100" fill="none" opacity=".48" stroke="#fff" strokeLinecap="round" strokeWidth="2" />
    <path d="M276 354h148" fill="none" opacity=".22" stroke="#343a66" strokeLinecap="round" strokeWidth="3" />
  </svg>;
}

function NintendoDsShell() {
  return <svg aria-hidden="true" className={styles.artwork} preserveAspectRatio="none" viewBox="0 0 460 480">
    <ShellPaint id="nds" />
    <path d="M35 6h390q31 0 32 31v178q-2 29-32 30H35q-30-2-32-31V38Q4 7 35 6Z" fill="url(#nds-shell)" filter="url(#nds-shadow)" stroke="var(--device-shadow)" strokeWidth="2" />
    <path d="M20 253h420q31 0 34 32v157q-2 32-34 33H20q-18-3-18-31V285q1-29 18-32Z" fill="url(#nds-shell)" filter="url(#nds-shadow)" stroke="var(--device-shadow)" strokeWidth="2" />
    <path d="M17 20h426v199H17Zm8 244h410v214H25Z" fill="none" opacity=".44" stroke="url(#nds-rim)" strokeWidth="3" />
    <path d="M14 226h432" fill="none" opacity=".32" stroke="#34383a" strokeWidth="2" />
    <g fill="#555c5f" opacity=".6"><circle cx="31" cy="264" r="3" /><circle cx="429" cy="264" r="3" /><circle cx="31" cy="264" r="1" fill="#fff" /><circle cx="429" cy="264" r="1" fill="#fff" /></g>
  </svg>;
}

export function ConsoleArtwork({ consoleId }: ArtworkProps) {
  switch (consoleId) {
    case "gb": return <GameBoyShell />;
    case "gbc": return <GameBoyColorShell />;
    case "gba": return <GameBoyAdvanceShell />;
    case "nds": return <NintendoDsShell />;
  }
}

export function Nintendo64ControllerArtwork() {
  return <svg aria-hidden="true" className={styles.n64Body} preserveAspectRatio="none" viewBox="0 0 640 400">
    <defs>
      <linearGradient id="n64-shell" x1="0" y1="0" x2=".8" y2="1">
        <stop offset="0" stopColor="var(--device-highlight)" />
        <stop offset=".55" stopColor="var(--device-body)" />
        <stop offset="1" stopColor="var(--device-shadow)" />
      </linearGradient>
    </defs>
    <path d="M145 16q-41 0-57 34L56 73Q14 89 14 138q0 45 38 64l58 30-36 100q-11 31 12 52 27 23 53 0l86-91 20-18 15 140q4 27 40 27t40-27l15-140 20 18 86 91q26 23 53 0 23-21 12-52l-36-100 58-30q38-19 38-64 0-49-42-65l-32-23q-16-34-57-34h-88q-18 0-30 14l-21 24-21-24q-12-14-30-14Z" fill="url(#n64-shell)" stroke="var(--device-shadow)" strokeWidth="4" transform="translate(0 -10) scale(1 .91)" />
    <path d="M100 281l-13 39m463-39 13 39M274 247l-6 41m98-41 6 41" fill="none" opacity=".34" stroke="#fff" strokeLinecap="round" strokeWidth="3" />
  </svg>;
}
