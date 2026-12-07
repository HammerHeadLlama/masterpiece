import type { ChainStep } from '../physics/chains';
import type { AxisKey } from './axes';

export interface View3D {
  show(on: boolean): void;
  setAxes(x: AxisKey, y: AxisKey, h: AxisKey): void;
  setColours(c: Uint8ClampedArray): void;
  setSelected(i: number): void;
  setChain(steps: ChainStep[], shown: number): void;
  resetView(): void;
}

export interface View3DEvents {
  hover(i: number | null, clientX: number, clientY: number): void;
  pick(i: number): void;
}
