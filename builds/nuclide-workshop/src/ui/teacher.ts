/** Teacher mode: larger type everywhere, including text drawn on canvases. */
export const isTeacher = (): boolean => document.body.classList.contains('teacher');
/** Canvas font scaled for teacher mode, e.g. cfont(11, 'ui-monospace, Menlo, monospace'). */
export const cfont = (px: number, family: string): string => `${(px * (isTeacher() ? 1.35 : 1)).toFixed(1)}px ${family}`;
/** Fired on window when teacher mode toggles, so canvases redraw. */
export const TEACHER_EVENT = 'teachermode';
/** Fired on window after the light/dark theme changes (toggle or OS); canvases repaint from the new CSS vars. */
export const THEME_EVENT = 'themechange';
