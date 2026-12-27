// Run with node scripts/render-tab-recess.mjs. Bake the stationary porcelain
// surface once; Android only translates the small texture during a gesture.
import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const scale = 4, width = 64, height = 50, radius = 22, halfStraight = 7;
const img = new PNG({ width: width * scale, height: height * scale });
const clamp = x => Math.min(1, Math.max(0, x));
const smooth = x => clamp(x) ** 2 * (3 - 2 * clamp(x));
const bell = x => Math.exp(-x*x);
for (let j = 0; j < img.height; j++) {
  for (let i = 0; i < img.width; i++) {
    const x = (i + .5) / scale - width / 2;
    const y = (j + .5) / scale - height / 2;
    // Distance from the capsule centreline. The normals rotate continuously
    // through the semicircular ends and meet the straight sides tangentially.
    const dx = Math.sign(x) * Math.max(0, Math.abs(x) - halfStraight);
    const distance = Math.hypot(dx, y);
    const d = radius - distance;
    const facing = (.56 * dx + .83 * y) / Math.max(distance, .001);
    // Rounded shoulder, curved wall and a smooth return to a flat white floor.
    const t = clamp(d / 6.2);
    const slope = 4 * t * (1 - t);
    const angle = Math.atan(1.16 * slope);
    const diffuse = Math.sin(angle) * facing;
    const occlusion = (1 - smooth(d / 8)) * (.054 - .028 * facing);
    const reflected = bell((angle - .56) / .21) * Math.max(0, facing) ** 3;
    const lip = bell((d + .55) / 1.05);
    const glaze = Math.max(0, -facing) * bell((d - 1.18) / .78);
    const foot = Math.max(0, facing) * bell((d - 5.95) / 1.35);
    const shade = clamp(occlusion - .062 * glaze + .052 * foot + .077 * (1 - Math.cos(angle)) - diffuse * .235
      - .105 * reflected + .108 * facing * lip + .045 * bell((d - 2) / 1.5) * Math.max(0,-facing));
    const at = (j * img.width + i) * 4;
    img.data[at] = 255 - 184 * shade;
    img.data[at + 1] = 255 - 163 * shade;
    img.data[at + 2] = 255 - 133 * shade;
    img.data[at + 3] = 255 * smooth((d + 2.3) / 2.4);
  }
}
writeFileSync(new URL('../assets/tab-recess.png', import.meta.url), PNG.sync.write(img));
