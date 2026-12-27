import { settings } from './settings.mjs';
const $ = (id) => document.getElementById(id);
const initial = await (await fetch('/state')).json();
const { schema } = initial;
const { baseline, validate, read, limits } = settings(schema);
const labels = ['浅色', '深色', '两者'];
const notes = {
  flat: '0% 整体放大，调高后中心逐渐压平',
  gain: '控制背景的放大与边缘弯折程度',
  dispersion: '控制彩色边缘的浓度与范围',
  shadeStrength: '调节内侧暗部的深浅和宽度',
  focusStrength: '调节柔光的亮度和扩散范围',
  contactStrength: '调节玻璃外侧的贴合感',
};
const names = {
  flat: '平面占比',
  gain: '折射',
  dispersion: '色散',
  shadeStrength: '内部明暗',
  focusStrength: '柔光',
  contactStrength: '阴影',
};
const fields = new Map(schema.groups.flatMap((g) => g.fields.map((v) => [v[0], v])));
fields.set('nightPower', ['nightPower', '深色反光', 0, 2, 0.05, 1, '×']);
let scope = initial.theme === 'dark' ? 1 : 0,
  profiles = initial.profiles,
  version = initial.target;
let sending = false,
  pending = false,
  compare = false,
  undo = null,
  toastTimer,
  frame = 0,
  conflict = false;
const current = () => profiles[scope === 2 ? 0 : scope];
const targets = () => (scope === 2 ? profiles : [current()]);
const mixed = (k) => scope === 2 && profiles[0][k] !== profiles[1][k];
const controls = [];
function notice(text) {
  $('msg').textContent = text;
  $('msg').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('msg').hidden = true), 2600);
}
function status(s) {
  const node = $('status'),
    t = s.theme === 'light' ? 0 : s.theme === 'dark' ? 1 : -1;
  const text = conflict
    ? '其他页面已修改参数，请刷新'
    : !s.connected
      ? '等待连接 · 请在手机上打开 EasyMint'
      : s.error
        ? '渲染失败 · ' + s.error
        : !s.visible
          ? '已连接 · 等待可见玻璃组件'
          : pending || sending || s.id !== version || s.rendered !== s.visible
            ? '正在同步到手机'
            : '手机已应用 · ' + labels[t] + ' · 第 ' + s.revision + ' 次更新';
  if (node.textContent !== text) node.textContent = text;
  node.dataset.state = text.startsWith('手机已应用') ? 'live' : 'wait';
  $('themeNote').textContent =
    scope !== 2 && t >= 0 && t !== scope
      ? '手机当前是' + labels[t] + '，请在 App 切换外观'
      : '正在调整' + (scope === 2 ? '深浅两套参数' : labels[scope] + '参数');
}
async function poll() {
  try {
    const s = await (await fetch('/status')).json();
    if (!sending && !pending && s.target !== version) conflict = true;
    status(s);
  } catch {
    $('status').textContent = '本机联调服务未连接';
    $('status').dataset.state = 'wait';
  }
}
async function send() {
  if (!pending || sending || conflict) return;
  pending = false;
  sending = true;
  try {
    const res = await fetch('/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ previous: version, profiles: compare ? baseline : profiles }),
    });
    const s = await res.json();
    if (!res.ok) {
      conflict = res.status === 409;
      notice(s.error);
      return;
    }
    version = s.target;
    status(s);
  } catch {
    pending = true;
    setTimeout(send, 1000);
    sending = false;
    return;
  } finally {
    sending = false;
  }
  if (pending) send();
  else setTimeout(poll, 100);
}
function sync() {
  pending = true;
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(send);
}
function edit(fn) {
  if (compare) {
    compare = false;
    notice('已返回调节值');
  }
  undo = null;
  fn();
  paint();
  sync();
}
function set(k, v, macro = false) {
  edit(() => {
    for (const t of targets()) {
      t[k] = v;
      if (!macro) continue;
      if (k === 'gain') t.bend = 1;
      if (k === 'dispersion') t.colorWidth = Math.min(1, 0.4 + 0.6 * v);
      if (k === 'shadeStrength') {
        t.shade = 1;
        t.shadeWidth = Math.min(2.5, 0.7 + 0.3 * v);
      }
      if (k === 'focusStrength') {
        t.focus = 1;
        t.focusWidth = Math.min(2.5, 0.72 + 0.28 * v);
        t.focusFade = Math.min(100, Math.round(32 + 10 * v));
      }
      if (k === 'contactStrength') {
        t.contact = 1;
        t.contactWidth = Math.min(2.5, 0.65 + 0.35 * v);
        t.contactSoft = 0.85 + 0.15 * v;
      }
    }
  });
}
function slider(parent, k, macro = false) {
  const [, name, lo, hi, step, def, unit] = fields.get(k);
  const id = (macro ? 'basic-' : 'detail-') + k;
  const node = document.createElement('div');
  node.className = 'control';
  node.innerHTML =
    '<label for="' +
    id +
    '">' +
    (macro ? names[k] : name) +
    '</label><div class="value"><input type="number" aria-label="' +
    (macro ? names[k] : name) +
    '数值"><span>' +
    unit +
    '</span></div><input type="range" id="' +
    id +
    '">' +
    (macro ? '<small>' + notes[k] + '</small>' : '');
  $(parent).append(node);
  const [n, r] = node.querySelectorAll('input');
  for (const input of [n, r]) Object.assign(input, { min: lo, max: hi, step });
  r.oninput = () => set(k, +r.value, macro);
  r.ondblclick = () => set(k, def, macro);
  n.onchange = () => {
    if (n.value !== '') {
      r.value = n.value;
      n.value = r.value;
      set(k, +r.value, macro);
    }
  };
  n.onkeydown = (e) => {
    if (e.key === 'Enter') n.blur();
  };
  n.onblur = paint;
  controls.push({ node, r, n, k, lo, hi });
}
function paint() {
  document
    .querySelectorAll('#themes button')
    .forEach((b, i) => b.setAttribute('aria-pressed', String(scope === i)));
  for (const { node, r, n, k, lo, hi } of controls) {
    if (!node.isConnected) continue;
    const v = k === 'nightPower' ? profiles[1][k] : current()[k];
    r.value = v;
    r.style.setProperty('--fill', (100 * (v - lo)) / (hi - lo) + '%');
    if (document.activeElement !== n) {
      n.placeholder = '不同';
      n.value = mixed(k) && k !== 'nightPower' ? '' : v;
    }
  }
  const g = $('group').value;
  for (const [id, k] of [
    ['adaptive', 'adaptive'],
    ['lines', 'lines'],
    ['layer', g],
  ]) {
    const b = $(id);
    b.setAttribute('aria-checked', mixed(k) ? 'mixed' : String(!!current()[k]));
    b.title = mixed(k) ? '两套设置不同' : '';
  }
  $('compare').textContent = compare ? '返回调节值' : '对照基准';
  $('compare').setAttribute('aria-pressed', String(compare));
  $('reset').textContent = undo ? '撤销恢复' : '恢复基准';
  $('hint').textContent = compare
    ? '手机正在显示基准。再次点击可返回。'
    : current().lines
      ? '上下白边和左右黑边独立于柔光。展开「精细调节」可调整浓度、宽度和圆角渐隐。'
    : current().adaptive
      ? '内圈柔光随背景明暗变化，细线和折射保持原样。'
      : '拖动后直接在手机查看。双击滑杆可还原这一项。';
  for (const el of $('modes').querySelectorAll('select'))
    el.value = (el.id === 'distribution' ? current() : profiles[1])[el.id];
}
for (const k of Object.keys(notes))
  slider(['flat', 'gain', 'dispersion'].includes(k) ? 'shape' : 'edges', k, true);
for (const g of schema.groups) $('group').add(new Option(g.title, g.id));
$('group').value = 'lines';
$('lines').onclick = () => set('lines', mixed('lines') ? 1 : +!current().lines);
$('group').onchange = () => {
  const g = schema.groups.find((a) => a.id === $('group').value);
  $('layer').hidden = g.id === 'surface';
  $('fine').replaceChildren();
  controls.splice(6);
  for (const [k] of g.fields) slider('fine', k);
  if (g.id === 'surface') slider('fine', 'nightPower');
  paint();
};
$('layer').onclick = () => {
  const id = $('group').value;
  if (id !== 'surface') set(id, +!current()[id]);
};
$('adaptive').onclick = () => set('adaptive', current().adaptive ? 0 : 1);
for (const [id, name, opts] of [
  ['distribution', '光影方向', ['方向光', '四周一致', '上下与左右相反']],
  ['night', '深色材质', ['原版', '暗场柔光']],
  ['invert', '深色反转', ['关闭', '明暗', '明暗与折射', '数值镜像']],
]) {
  const label = document.createElement('label');
  label.textContent = name;
  const el = document.createElement('select');
  el.id = id;
  opts.forEach((n, i) => el.add(new Option(n, i)));
  label.append(el);
  $('modes').append(label);
  el.onchange = () => {
    if (id === 'distribution') set(id, +el.value);
    else edit(() => (profiles[1][id] = +el.value));
  };
}
$('group').onchange();
document.querySelectorAll('#themes button').forEach(
  (el, i) =>
    (el.onclick = () => {
      scope = i;
      paint();
      poll();
    }),
);
$('compare').onclick = () => {
  compare = !compare;
  paint();
  sync();
};
$('reset').onclick = () => {
  compare = false;
  if (undo) {
    profiles = undo;
    undo = null;
  } else {
    undo = structuredClone(profiles);
    profiles = structuredClone(baseline);
  }
  paint();
  sync();
};
$('export').onclick = () => {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify({ type: 'mint-lab-1', profiles: validate(profiles) }, null, 2)], {
      type: 'application/json',
    }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = 'EasyMint-live-glass.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 8000);
};
$('load').onclick = () => $('file').click();
$('file').onchange = async (e) => {
  try {
    const data = read(JSON.parse(await e.target.files[0].text()));
    edit(() => {
      profiles = data;
    });
    notice('已导入两套参数');
  } catch (err) {
    notice(err.message);
  }
  e.target.value = '';
};
status(initial);
setInterval(poll, 650);
