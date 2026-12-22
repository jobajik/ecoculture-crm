export type SceneLine = { key: string; crop: string; label: string; boxes: number };
export type SceneHit = { type: "plants" } | { type: "box"; key: string };
export interface ShopScene {
  size(w: number, h: number, inset: { l: number; r: number; t: number; b: number }): void;
  crop(key: string): void;
  sync(lines: SceneLine[]): void;
  extra(line: SceneLine): void;
  depart(done: () => void): void;
  arrive(): void;
  start(): void;
  CAP: number;
  readonly mode: "idle" | "go" | "away" | "come";
  ready: Promise<unknown>;
  _test(seconds: number): void;
}
export function createScene(canvas: HTMLCanvasElement, crops: Record<string, { road: string; box: string }>, hooks: { hit(h: SceneHit): void }): ShopScene;
