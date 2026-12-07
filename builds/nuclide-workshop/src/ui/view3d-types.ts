import type { ChainStep } from '../physics/chains';
import type { AxisKey } from './axes';

export interface View3D {
  show(on: boolean): void;
  setAxes(x: AxisKey, y: AxisKey, h: AxisKey): void;
  setColours(c: Uint8ClampedArray): void;
  setSelected(i: number): void;
  setChain(steps: ChainStep[], shown: number): void;
  /** Faint one-step decay arrows for the selected nuclide (empty to clear). */
  setPreview(steps: ChainStep[]): void;
  /** Tween the bars back down to the flat top view; resolves when it lands. */
  flatten(): Promise<void>;
  resetView(): void;
}

export interface View3DEvents {
  hover(i: number | null, clientX: number, clientY: number): void;
  pick(i: number): void;
}
