/** Teacher mode: larger type everywhere, including text drawn on canvases. */
export const isTeacher = (): boolean => document.body.classList.contains('teacher');
/** Canvas font scaled for teacher mode, e.g. cfont(11, 'ui-monospace, Menlo, monospace'). */
export const cfont = (px: number, family: string): string => `${(px * (isTeacher() ? 1.35 : 1)).toFixed(1)}px ${family}`;
/** Fired on window when teacher mode toggles, so canvases redraw. */
export const TEACHER_EVENT = 'teachermode';
/** Fired on window after the light/dark theme changes (toggle or OS); canvases repaint from the new CSS vars. */
export const THEME_EVENT = 'themechange';

/**
 * SVG figures size their text in viewBox units through the CSS var --svg-fs, so text shrinks with the
 * figure on a phone. This keeps it at or above the canvas floor: 11px rendered (12px in teacher mode).
 * Sets --svg-fs on the svg to max(basePx, floor / scale), scale = rendered width / viewBox width, and
 * calls onChange (if given) when that value changes, so a figure can re-space labels for the new size.
 * fs() returns the current value in viewBox units; stop() disconnects (call it from the station cleanup).
 */
export function svgTextFloor(svg: SVGSVGElement, basePx = 11.5, onChange?: () => void): { fs: () => number; stop: () => void } {
  let cur = basePx;
  const apply = () => {
    const vb = svg.viewBox.baseVal;
    const w = svg.getBoundingClientRect().width;
    if (!vb || !vb.width || !w) return;
    const floor = isTeacher() ? 12 : 11;
    const next = Math.ceil(Math.max(basePx, floor / (w / vb.width)) * 10 - 1e-9) / 10; // round up: never under the floor
    if (next === cur && svg.style.getPropertyValue('--svg-fs')) return;
    cur = next;
    svg.style.setProperty('--svg-fs', `${next}px`);
    onChange?.();
  };
  const ro = new ResizeObserver(apply);
  ro.observe(svg);
  window.addEventListener(TEACHER_EVENT, apply);
  apply();
  return { fs: () => cur, stop: () => { ro.disconnect(); window.removeEventListener(TEACHER_EVENT, apply); } };
}
