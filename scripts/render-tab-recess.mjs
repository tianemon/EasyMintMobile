// Bake both ceramic surfaces at 8 samples per dp. Only the bitmap moves at runtime.
import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const scale = 8, width = 58, height = 44;
const angle = 69 * Math.PI / 180, depth = 4.8, entrance = 2.4, bottom = 0.9;
const sin = Math.sin(angle), cos = Math.cos(angle);
const start = entrance * sin;
const rise = depth - (entrance + bottom) * (1 - cos);
const run = rise * cos / sin, end = start + run, span = end + bottom * sin;
const clamp = x => Math.min(1, Math.max(0, x));
const ease = x => clamp(x) ** 2 * (3 - 2 * clamp(x));
const bell = x => Math.exp(-x*x);
const density = .82 + .18 * depth / 4.6;

// Two tangent arcs joined by a straight wall. The floor and the outer plane
// are parallel and share the same base colour.
function tilt(d) {
  if (d < start) return Math.asin(clamp(d / entrance));
  if (d < end) return angle;
  return Math.asin(clamp((span - d) / bottom));
}
for (const dark of [false, true]) {
  const base = dark ? [33,34,38] : [246,246,248];
  const image = new PNG({ width: width*scale, height: height*scale });
  const data = new Uint8ClampedArray(image.data.buffer, image.data.byteOffset, image.data.byteLength);
  for (let j=0; j<image.height; j++) for (let i=0; i<image.width; i++) {
    const x = (i+.5)/scale - width/2, y = (j+.5)/scale - height/2;
    const u = Math.sign(x)*Math.max(0, Math.abs(x)-(width-height)/2);
    const r = Math.hypot(u,y), d = height/2-r;
    if (d <= 0 || d > 14.49) continue; // Flat centre inherits the matching tab fill.
    const facing = (.56*u+.83*y)/Math.max(.001,r);
    const upper = Math.max(0,-facing), lower = Math.max(0,facing);
    const q = tilt(Math.round(d*100)/100);
    const wall = Math.sin(q)*upper;
    const occlusion = (.12+.45*upper)*(1-Math.cos(q));
    const shadow = upper*(1-ease((d-span-depth*.30*upper+1.3)/2.9))*ease(d/(entrance*.87))*(.12+.022*depth);
    const gloss = bell((q-.48)/.205)*lower**2 + .38*bell((q-.24)/.135)*upper*(1-ease((d-end)/(bottom*sin)));
    const bounce = bell((d-(start+end)/2)/(.9+run*.4))*lower;
    const offset = (j*image.width+i)*4;
    if (dark) {
      const shade = clamp((wall*.40+shadow*1.9+occlusion*.58)*density);
      const shine = (.075*Math.sin(q)*lower+.025*gloss+.114*bounce)*density;
      for (let k=0;k<3;k++) data[offset+k] = base[k]*(1-.9*shade)+[155,163,178][k]*shine;
    } else {
      const shade = clamp((.18*wall+.78*shadow+.16*occlusion-.074*gloss)*density);
      for (let k=0;k<3;k++) data[offset+k] = base[k]-[183,161,135][k]*shade+9*(bounce+.17*Math.sin(q)*lower+.09*gloss);
    }
    data[offset+3] = 255*ease(d/.25);
  }
  const name = dark ? 'tab-recess-dark.png' : 'tab-recess.png';
  writeFileSync(new URL('../assets/'+name,import.meta.url), PNG.sync.write(image));
}
