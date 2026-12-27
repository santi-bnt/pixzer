export type InputTransition = { action: string; pressed: boolean };
export class PlayerInputRouter {
  setSourceActions(source: string, actions: readonly string[]): InputTransition[];
  releaseSource(source: string): InputTransition[];
  clear(): InputTransition[];
  pressedActions(): Set<string>;
}
export function dpadActionsAt(x: number, y: number, width: number, height: number, neutralRadius?: number): string[];
