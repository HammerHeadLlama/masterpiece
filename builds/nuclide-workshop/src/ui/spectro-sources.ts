export const SPECTRO_SOURCES = ['60co', '137cs', '22na', '133ba'] as const;
export type SpectroSource = (typeof SPECTRO_SOURCES)[number];
