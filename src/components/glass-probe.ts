export type Probe = { visible: number; circle: number; width: number; diameter: number; reset: number };
export type ProbePoint = { x: number; y: number };
export type ProbeFrame = { width: number; height: number };

/** Keep a real circle even in split screen or with a tall keyboard. */
export function probeSize(frame: ProbeFrame, probe: Probe): ProbeFrame {
  const width = Math.max(0, frame.width - 8);
  const height = Math.max(0, frame.height - 8);
  if (probe.circle) {
    const diameter = Math.min(width, height, probe.diameter);
    return { width: diameter, height: diameter };
  }
  const length = Math.min(width, probe.width);
  return { width: length, height: Math.min(length, height, Math.max(40, Math.round(length * 2 / 7))) };
}

export function probeCenter(frame: ProbeFrame, size: ProbeFrame, point: ProbePoint): ProbePoint {
  const x = 4 + size.width / 2, y = 4 + size.height / 2;
  return {
    x: Math.max(x, Math.min(frame.width - x, point.x)),
    y: Math.max(y, Math.min(frame.height - y, point.y)),
  };
}
