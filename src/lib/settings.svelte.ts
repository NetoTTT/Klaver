export type ColorMode = 'rainbow' | 'mono';

class Settings {
  colorMode     = $state<ColorMode>('rainbow');
  monoColor     = $state<[number, number, number]>([80, 220, 255]);
  showKeyLabels = $state(false);
}

export const settings = new Settings();

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]: [number, number, number]): string {
  return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
}
