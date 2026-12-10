// Mirrors the desktop VoiceInputButton recording trace. Units are logical pixels.
export const waveWidth = 68;
export const waveHeight = 26;
export const waveCenter = waveHeight / 2;
export const flatEndWidth = 8;
export const maxPeakSpacing = 4;
// Halving both the peak spacing and step duration preserves horizontal speed.
export const scrollStepMs = 115 / 2;
export const waveformGain = 1.12;
export const flatWavePath = (width: number) => `M0 ${waveCenter}H${width}`;

export function wavePath(samples: readonly number[], offset: number, width: number, peakSpacing: number): string {
  const waveSpan = width - flatEndWidth * 2;
  let path = `M0 ${waveCenter}H${flatEndWidth}`;
  let previousX = flatEndWidth, previousY = waveCenter;
  function curveTo(x: number, y: number) {
    // Longer horizontal tangents steepen the middle of each transition while rounding its ends.
    const tangent = (x - previousX) * 0.8;
    const startControl = (previousX + tangent).toFixed(2);
    const endControl = (x - tangent).toFixed(2);
    path += `C${startControl} ${previousY.toFixed(2)} ${endControl} ${y.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)}`;
    previousX = x;
    previousY = y;
  }
  for (const [index, sample] of samples.entries()) {
    const x = waveSpan - (samples.length - index - 0.5) * peakSpacing - offset;
    if (x <= 0 || x >= waveSpan) continue;
    // Ease history out on the left without hiding new peaks on the right.
    const taper = Math.min(1, x / (peakSpacing * 6));
    curveTo(flatEndWidth + x, waveCenter + sample * taper * (waveCenter - 2));
  }
  curveTo(width - flatEndWidth, waveCenter);
  return `${path}H${width}`;
}

