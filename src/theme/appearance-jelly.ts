export const JELLY_OVERHANG = 7;

/** PanResponder supplies horizontal velocity in logical pixels per millisecond. */
export function jellyStrength(velocity: number): number {
  const t = Math.min(1, Math.max(0, (Math.abs(velocity) - 0.16) / 0.63));
  return t * t * (3 - 2 * t);
}

export function jellyScale(width: number, height: number, trackHeight: number) {
  const raisedHeight = Math.max(height, trackHeight + JELLY_OVERHANG * 2);
  const narrowWidth = Math.min(width, raisedHeight * 0.9);
  return { x: width > 0 ? narrowWidth / width : 1, y: height > 0 ? raisedHeight / height : 1 };
}

/** Integrate the shape independently of the thumb's finger-tracking position. */
export function advanceJelly(
  value: number,
  velocity: number,
  target: number,
  elapsedMs: number,
  dragging: boolean,
) {
  const stiffness = dragging ? 265 : 232;
  const damping = dragging ? 27 : 13;
  let remaining = Math.min(40, Math.max(0, elapsedMs));
  while (remaining > 0) {
    const step = Math.min(remaining, 8);
    const dt = step / 1000;
    velocity += (stiffness * (target - value) - damping * velocity) * dt;
    value += velocity * dt;
    remaining -= step;
  }
  return { value, velocity };
}
