import { DirectionalLight, HemisphereLight, OrthographicCamera, Scene, WebGLRenderer, Group, Mesh, MeshBasicMaterial, Shape, ShapeGeometry } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { bindMaid, poseMs } from './pose.mjs';

function fail() { document.title = 'error'; }

async function mount() {
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.domElement.addEventListener('webglcontextlost', fail);
  renderer.setSize(240, 260, false);
  document.body.appendChild(renderer.domElement);
  const name = location.hash.slice(1);
  if (!['maid','energy','overtime','builder','teacher','catgirl'].includes(name)) return fail();
  const { scene: maid } = await new GLTFLoader().loadAsync(name+'.glb');
  const pose = bindMaid(maid);
  const world = new Scene();
  const camera = new OrthographicCamera(-4.8, 4.8, 5.2, -5.2, .1, 80);
  camera.position.set(0, 4.8, 21);
  const key = new DirectionalLight(0xfff7ed, 1.5);
  key.position.set(3, 7, 8);
  world.add(maid, new HemisphereLight(0xfffaf8, 0xd7dafb, 2.4), key);
  await renderer.compileAsync(world, camera);
  const wipeHand = maid.getObjectByName('HandL') ?? maid.getObjectByName('Hand.L');
  let cloth;
  function wipeProp(cue, elapsed) {
    const t = elapsed / poseMs.wipe;
    const visible = cue === 'wipe' && wipeHand && t > .13 && t < .84;
    if (cloth) cloth.visible = !!visible;
    if (!visible) return;
    if (!cloth) {
      // Small folded cloth, built once on demand. No new model or asset.
      cloth = new Group();
      const piece = (points, color, z) => {
        const outline = new Shape();
        points.forEach(([x,y], i) => i ? outline.lineTo(x, y) : outline.moveTo(x, y));
        outline.closePath();
        const mesh = new Mesh(new ShapeGeometry(outline), new MeshBasicMaterial({ color }));
        mesh.position.z = z;
        cloth.add(mesh);
      };
      piece([[-.52,.12], [.32,.20], [.54,-.52], [-.40,-.62]], 0xd4e7ed, 0);
      piece([[.32,.20], [.54,-.52], [.22,-.34]], 0x749ba8, .006);
      piece([[-.40,-.62], [.54,-.52], [.44,-.62], [-.34,-.73]], 0xa2c2cf, .007);
      world.add(cloth);
    }
    wipeHand.getWorldPosition(cloth.position);
    cloth.position.z += .16;
    cloth.rotation.z = -.16 + .30 * Math.sin(t * Math.PI * 7);
    cloth.scale.setScalar(Math.min(1, (t - .13) / .06, (.84 - t) / .08));
  }
  let frame = 0;
  function play(cue) {
    const free = cue.startsWith('score:');
    if (free) cue = JSON.parse(cue.slice(6));
    else if (!Object.prototype.hasOwnProperty.call(poseMs, cue)) return false;
    const length = free ? cue.length : poseMs[cue];
    if (!Number.isFinite(length) || length < 0 || length > 30000) return false;
    cancelAnimationFrame(frame);
    const start = performance.now();
    let last = -Infinity;
    function paint() {
      const elapsed = performance.now() - start;
      if (elapsed - last >= 31 || elapsed >= length) {
        pose(cue, elapsed);
        wipeProp(cue, elapsed);
        renderer.render(world, camera);
        last = elapsed;
      }
      if (elapsed < length) frame = requestAnimationFrame(paint);
    }
    paint();
    return true;
  }
  play('still');
  window.play = play;
  document.title = 'ready';
}
mount().catch(fail);
