import { darkColors, lightColors, miboNeutral } from './tokens';
import type { ThemeColors } from './tokens';

export const themeSteps = 16;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function rgba(color: string): number[] {
  if (color === 'transparent') return [0, 0, 0, 0];
  if (color.startsWith('#')) {
    let hex = color.slice(1);
    if (hex.length === 3 || hex.length === 4) hex = [...hex].map(digit => digit.repeat(2)).join('');
    return [0, 2, 4, 6].map(offset => offset === 6
      ? (hex.length === 8 ? parseInt(hex.slice(offset, offset + 2), 16) / 255 : 1)
      : parseInt(hex.slice(offset, offset + 2), 16));
  }
  const channels = color.slice(color.indexOf('(') + 1, -1).split(',').map(Number);
  return [channels[0], channels[1], channels[2], channels[3] ?? 1];
}

function mixPalette<T extends Record<string, string>>(start: T, end: T): readonly T[] {
  const channels = Object.keys(start).map(key => ({
    key, from: start[key], to: end[key], a: rgba(start[key]), b: rgba(end[key]),
  }));
  const mid = Array.from({ length: themeSteps - 1 }, (_, i) => {
    const t = (i + 1) / themeSteps;
    return Object.fromEntries(channels.map(({ key, from, to, a, b }) => {
      if (from === to) return [key, from];
      const alpha = lerp(a[3], b[3], t);
      // Premultiply channels so transparent glass swatches don't acquire a black fringe.
      const rgb = a.slice(0, 3).map((channel, index) =>
        alpha === 0 ? 0 : Math.round(lerp(channel * a[3], b[index] * b[3], t) / alpha));
      return [key, `rgba(${rgb.join(',')},${alpha.toFixed(4)})`];
    })) as T;
  });
  return [start, ...mid, end];
}

const mist = {
  light: { ...lightColors, ...miboNeutral.light, toolTitle: miboNeutral.light.textMuted,
    systemLabel: miboNeutral.light.textSecondary, logText: miboNeutral.light.textSecondary,
    projectChevron: miboNeutral.light.textSecondary },
  dark: { ...darkColors, ...miboNeutral.dark, toolTitle: miboNeutral.dark.textMuted,
    systemLabel: miboNeutral.dark.textSecondary, logText: miboNeutral.dark.textSecondary,
    projectChevron: miboNeutral.dark.textSecondary },
};

export const mistPalettes = mixPalette<ThemeColors>(mist.light, mist.dark);
