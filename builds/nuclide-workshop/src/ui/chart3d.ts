import type { View3D } from '../main';
export function createView3D(_host: HTMLElement, _labels: HTMLElement, _ev: { hover(i: number | null, cx: number, cy: number): void; pick(i: number): void }): View3D {
  return { show() {}, setAxes() {}, setColours() {}, setSelected() {}, setChain() {}, resetView() {} };
}
