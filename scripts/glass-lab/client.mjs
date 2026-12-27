import {
  sections,
  responseKeys,
  groupValues,
  isDarkOnly,
  selectedThemes,
  lineLevelField,
  settings,
  blocks,
  displayValue,
  setValue,
} from './settings.mjs';
const $ = (id) => document.getElementById(id);
const initial = await (await fetch('/state')).json();
const { schema, probe } = initial;
const { baseline, validate, read } = settings(schema);
const labels = ['浅色', '深色', '两者'];
const fields = new Map(schema.groups.flatMap((g) => g.fields.map((row) => [row[0], row])));
fields.set('nightPower', ['nightPower', '深色反光', 0, 2, 0.05, 1, '×']);
fields.set('refraction', ['refraction', '总倍率', 0, 19.8, 0.01, 2.2, '×']);
fields.set('lineLevel', lineLevelField);
const modes = {
  distribution: ['光影方向', ['方向光', '四周一致', '上下与左右相反']],
  night: ['深色光影', ['原版', '暗场柔光', '浅色光路']],
  invert: ['深色反转', ['关闭', '明暗', '明暗与折射', '数值镜像']],
};
const cards = [],
  switches = [],
  selectors = [];
const effective = (k) => (isDarkOnly(k) ? profiles[1] : current());
const editable = (k) => (isDarkOnly(k) ? [profiles[1]] : targets());
const icon = (k) => '<svg aria-hidden="true"><use href="#i' + k + '"></use></svg>';
let scope = initial.comparison ?? (initial.theme === 'dark' ? 1 : 0),
  profiles = initial.profiles,
  version = initial.target;
let pendingScope = null;
let sending = false,
  pending = false,
  compare = initial.comparison != null,
  toastTimer,
  frame = 0,
  conflict = false;
const current = () => profiles[scope === 2 ? 0 : scope];
const targets = () => (scope === 2 ? profiles : [current()]);
const mixed = (k) =>
  scope === 2 && !isDarkOnly(k) && displayValue(profiles[0], k) !== displayValue(profiles[1], k);
const controls = [];
const undo = [null, null];
const copies = [new Map(), new Map()];
const indices = () => selectedThemes(scope);
const highlights = new WeakMap();
const adaptiveLevels = { focus: new WeakMap(), contact: new WeakMap() };
let category = 'light';
const sectionNodes = new Map();
const probeRange = $('probe-range'),
  probeNumber = $('probe-number');
function drawProbe() {
  const circle = !!probe.circle;
  const value = circle ? probe.diameter : probe.width;
  const [min, max] = circle ? [44, 240] : [104, 336];
  $('probe-on').setAttribute('aria-checked', String(!!probe.visible));
  $('probe-bar').setAttribute('aria-pressed', String(!circle));
  $('probe-circle').setAttribute('aria-pressed', String(circle));
  $('probe-size').querySelector('label').textContent = circle ? '直径' : '长度';
  for (const el of [probeRange, probeNumber]) Object.assign(el, { min, max, step: 1, value });
  probeRange.style.setProperty('--fill', (100 * (value - min)) / (max - min) + '%');
}
function updateProbe(change) {
  Object.assign(probe, { visible: 1 }, change);
  drawProbe();
  sync();
}
$('probe-on').onclick = () => updateProbe({ visible: 1 - probe.visible });
$('probe-bar').onclick = () => updateProbe({ circle: 0 });
$('probe-circle').onclick = () => updateProbe({ circle: 1 });
$('probe-center').onclick = () => updateProbe({ reset: (probe.reset + 1) % 1000001 });
probeRange.oninput = () => updateProbe({ [probe.circle ? 'diameter' : 'width']: +probeRange.value });
probeRange.ondblclick = () => updateProbe(probe.circle ? { diameter: 96 } : { width: 168 });
probeNumber.onchange = () => {
  if (probeNumber.value === '') {
    drawProbe();
    return;
  }
  probeRange.value = probeNumber.value;
  probeRange.oninput();
};
probeNumber.onkeydown = (e) => {
  if (e.key === 'Enter') probeNumber.blur();
};
drawProbe();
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
  const changedScope = pendingScope ?? scope;
  pendingScope = null;
  sending = true;
  try {
    const res = await fetch('/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        previous: version,
        profiles,
        probe,
        scope: changedScope,
        compare: compare ? scope : null,
      }),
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
    queueScope(changedScope);
    setTimeout(send, 1000);
    sending = false;
    return;
  } finally {
    sending = false;
  }
  if (pending) send();
  else setTimeout(poll, 100);
}
function queueScope(value) {
  pendingScope = pendingScope === null || value === pendingScope ? value : 2;
}
function sync() {
  queueScope(scope);
  pending = true;
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(send);
}
function edit(fn) {
  if (compare) {
    compare = false;
    notice('已返回调节值');
  }
  for (const i of indices()) undo[i] = null;
  fn();
  // An edit to a different card must not discard this group's undo.
  for (const i of indices()) {
    for (const [id, { applied }] of copies[i]) {
      if (Object.keys(applied).some(k => profiles[i][k] !== applied[k])) copies[i].delete(id);
    }
  }
  paint();
  sync();
}
function copyGroup(block) {
  if (scope === 2 || block.dark) return;
  const history = copies[scope];
  const saved = history.get(block.id);
  edit(() => {
    if (saved) {
      Object.assign(current(), saved.before);
      history.delete(block.id);
    } else {
      const before = groupValues(current(), block, schema);
      const applied = groupValues(profiles[1 - scope], block, schema);
      history.set(block.id, { before, applied });
      Object.assign(current(), applied);
    }
  });
  notice(block.name + (saved ? '已撤销复制' : '已从' + labels[1 - scope] + '复制'));
}
function assign(k, v, block) {
  edit(() => {
    const group = block.groups[k];
    for (const t of editable(k)) {
      setValue(t, k, v);
      if (group && k !== 'railPull') t[group] = 1;
      if (block.id === 'classic' && k !== 'classicMix' && t.classicMix === 0) t.classicMix = 100;
      if (block.id === 'faces' && k !== 'faceMix' && t.faceMix === 0) t.faceMix = 100;
      if (block.id === 'faces' && t.faceMix > 0) {
        t.contact = 1;
        t.focus = 1;
      }
      if (['classic', 'color'].includes(block.id) && v > 0) t.bend = 1;
      if (k === 'shine' && !t.box && !t.spark) restoreHighlight(t);
      if (k === 'nightPower') t.night = 1;
    }
  });
}
function slider(parent, k, block, label) {
  const [, name, lo, hi, step, , unit] = fields.get(k);
  const title = label || name;
  const node = document.createElement('div');
  node.className = 'control';
  const id = 'range-' + k;
  node.innerHTML =
    '<label for="' +
    id +
    '">' +
    title +
    '</label><div class="value"><input type="number" aria-label="' +
    block.name +
    ' ' +
    title +
    '数值"><span>' +
    unit +
    '</span></div><input type="range" id="' +
    id +
    '">';
  parent.append(node);
  const [n, r] = node.querySelectorAll('input');
  for (const el of [n, r]) Object.assign(el, { min: lo, max: hi, step });
  r.oninput = () => assign(k, +r.value, block);
  r.ondblclick = () =>
    edit(() => {
      for (const t of editable(k)) resetKey(t, k);
    });
  n.onchange = () => {
    if (n.value !== '') {
      r.value = n.value;
      n.value = r.value;
      assign(k, +r.value, block);
    }
  };
  n.onkeydown = (e) => {
    if (e.key === 'Enter') n.blur();
  };
  n.onblur = paint;
  controls.push({ node, r, n, k, lo, hi });
}
function resetKey(t, k) {
  const source = baseline[profiles.indexOf(t)];
  const keys = k === 'refraction' ? ['gain', 'bendStrength'] : [k];
  for (const key of keys) setValue(t, key, source[key]);
}
function makeSwitch(parent, k, title, withLabel = false) {
  const el = document.createElement('button');
  el.id = 'toggle-' + k;
  el.setAttribute('role', 'switch');
  el.setAttribute('aria-label', title);
  el.innerHTML = (withLabel ? title : '') + '<i></i>';
  el.onclick = () =>
    edit(() => {
      const next = mixed(k) || !current()[k] ? 1 : 0;
      for (const t of targets()) t[k] = next;
    });
  parent.append(el);
  switches.push({ el, k });
}
function makeSelect(parent, k) {
  const [name, opts] = modes[k];
  const label = document.createElement('label');
  label.className = 'row selector';
  label.textContent = name;
  const select = document.createElement('select');
  select.id = k;
  const mixedOption = new Option('两者不同', '');
  mixedOption.disabled = true;
  select.add(mixedOption);
  opts.forEach((n, i) => select.add(new Option(n, i)));
  label.append(select);
  parent.append(label);
  selectors.push({ select, k });
  select.onchange = () =>
    edit(() => {
      for (const t of editable(k)) t[k] = +select.value;
    });
}
function restoreHighlight(t) {
  const saved = highlights.get(t);
  if (saved) Object.assign(t, saved);
  else t.box = 1;
}
function makeCard(block) {
  const { id, name, key, items } = block;
  const card = $('template').content.firstElementChild.cloneNode(true);
  block.card = card;
  const copy = card.querySelector('.copy-group');
  if (block.dark) copy.remove();
  else copy.onclick = () => copyGroup(block);
  card.id = 'card-' + id;
  card.setAttribute('aria-labelledby', 'title-' + id);
  const title = card.querySelector('h2');
  title.id = 'title-' + id;
  title.innerHTML = icon(block.icon) + name;
  const extra = card.querySelector('.extras');
  const body = card.querySelector('.fine');
  const toggle = Object.hasOwn(schema.switches, id);
  block.groups = {};
  if (toggle) {
    makeSwitch(extra, id, name);
    block.groups[key] = id;
  }
  if (responseKeys[id]) {
    const field = responseKeys[id],
      saved = adaptiveLevels[id];
    const btn = document.createElement('button');
    btn.id = field;
    btn.className = 'response';
    btn.innerHTML = icon('Sun') + '随背景';
    btn.setAttribute('aria-label', name + '随背景调节');
    btn.title = '暂停或恢复本层的背景响应强度';
    btn.onclick = () =>
      edit(() => {
        const enable = targets().some((p) => !p[field] || !p[id]);
        for (const p of targets()) {
          if (enable) {
            p[field] = p[field] || saved.get(p) || 1;
            p[id] = 1;
          } else {
            saved.set(p, p[field]);
            p[field] = 0;
          }
        }
      });
    extra.prepend(btn);
  }
  if (id === 'dark') extra.textContent = '仅深色';
  if (id === 'classic') extra.textContent = '连续 / 倒角';
  if (id === 'geometry') extra.textContent = '相对基准';
  if (id === 'highlights') {
    const btn = document.createElement('button');
    btn.id = 'highlightSwitch';
    btn.setAttribute('role', 'switch');
    btn.setAttribute('aria-label', name);
    btn.innerHTML = '<i></i>';
    btn.onclick = () =>
      edit(() => {
        const enable = targets().some((t) => !t.box && !t.spark);
        for (const t of targets()) {
          if (enable) {
            if (!t.box && !t.spark) restoreHighlight(t);
          } else {
            highlights.set(t, { box: t.box, spark: t.spark });
            t.box = t.spark = 0;
          }
        }
      });
    extra.append(btn);
  }
  slider(card.querySelector('.master'), key, block, block.label);
  const summary = card.querySelector('summary');
  summary.setAttribute('aria-label', name + '精细调节');
  const hint = {
    bend: '总倍率合并了折射位移和整体强度，范围 0–19.8。底栏按压内收只作用于超出底座的滑块，0% 保留原折射。',
    geometry: '厚度和中心放大以原效果为 1 倍。倒角宽度、曲面高度沿用第一版的比例单位。',
    classic: '0% 使用连续凸透镜，100% 使用第一版倒角光路。改下方参数会开启倒角光路。',
    faces: '100% 采用分向设置。四边的内柔光和外阴影分别以原图层强度为基础。细线不随之变化。',
    color: '分色强度控制总量，色散范围控制覆盖面。通道偏移可使彩边更明显。背景模糊太强时可调低磨砂。',
    lines: '总强度 100% 保持原浓度。上下、左右分别乘以总强度，实际浓度最高 100%。',
    focus: '玻璃内侧，背景越亮柔光越强。固定细线保持不变。',
    contact: '玻璃外侧，背景越亮投影越深。固定细线保持不变。',
    shade: '内侧的暗部与贴边阴影，不影响轮廓外侧的投影。',
    rim: '曲面上的环境反射，与固定的黑白细线分开。',
    highlights: '反光强度同时控制主反光和点光。',
    surface: '0% 整体放大，调高后中心逐渐压平。',
    dark: '蒙版只压暗玻璃下的画面。浅色光路沿用浅色的计算方式，暗场柔光可另调反光强度。',
  }[id];
  if (hint) {
    const note = document.createElement('small');
    note.textContent = hint;
    body.append(note);
  }
  let group = toggle ? id : null;
  const paired = id === 'faces' || id === 'lines';
  const slot = paired ? document.createElement('div') : body;
  if (paired) {
    slot.className = 'paired';
    body.append(slot);
  }
  for (const k of items) {
    if (modes[k]) makeSelect(body, k);
    else if (Object.hasOwn(schema.switches, k)) {
      group = k;
      makeSwitch(body, k, k === 'box' ? '主反光' : '点与弧光', true);
    } else {
      if (group) block.groups[k] = group;
      const matching = {
        adaptive: '背景响应强度',
        shadowAdaptive: '背景响应强度',
        focusWidth: '内光宽度',
        contactWidth: '外影宽度',
        focusShift: '向内偏移',
        contactGap: '向外偏移',
        focusFade: '向内渐隐范围',
        contactSoft: '向外渐隐范围',
      };
      slider(k === 'lineFade' ? body : slot, k, block, matching[k]);
    }
  }
  const reset = document.createElement('button');
  reset.className = 'local-reset';
  reset.innerHTML = icon('RotateCcw') + '重置本组';
  reset.setAttribute('aria-label', '重置' + name);
  reset.onclick = () =>
    edit(() => {
      for (const k of [key, ...items, ...(toggle ? [id] : [])]) for (const t of editable(k)) resetKey(t, k);
    });
  body.append(reset);
  cards.push(block);
}
function paint() {
  document
    .querySelectorAll('#themes button')
    .forEach((b, i) => b.setAttribute('aria-pressed', String(scope === i)));
  for (const { r, n, k, lo, hi } of controls) {
    const v = displayValue(effective(k), k);
    r.value = v;
    r.style.setProperty('--fill', (100 * (v - lo)) / (hi - lo) + '%');
    if (document.activeElement !== n) {
      n.placeholder = '不同';
      n.value = mixed(k) ? '' : +v.toFixed(4);
    }
  }
  for (const { el, k } of switches) el.setAttribute('aria-checked', mixed(k) ? 'mixed' : String(!!current()[k]));
  for (const { select, k } of selectors) select.value = mixed(k) ? '' : effective(k)[k];
  for (const [id, field] of Object.entries(responseKeys)) {
    const states = targets().map((t) => !!(t[id] && t[field]));
    $(field).setAttribute(
      'aria-pressed',
      states.every(Boolean) ? 'true' : states.some(Boolean) ? 'mixed' : 'false',
    );
  }
  const highlight = targets().map((t) => !!(t.box || t.spark));
  $('highlightSwitch').setAttribute(
    'aria-checked',
    highlight.every(Boolean) ? 'true' : highlight.some(Boolean) ? 'mixed' : 'false',
  );
  for (const { card, id, dark } of cards) {
    card.hidden = !!dark && scope === 0;
    if (!dark) {
      const copy = card.querySelector('.copy-group');
      copy.hidden = scope === 2;
      if (!copy.hidden) {
        const label = copies[scope].has(id) ? '撤销复制' : '从' + labels[1 - scope] + '复制';
        if (copy.textContent !== label) {
          copy.textContent = label;
          copy.setAttribute('aria-label', label + ' · ' + card.querySelector('h2').textContent);
        }
      }
    }
    const off =
      id === 'highlights'
        ? !highlight.some(Boolean)
        : Object.hasOwn(schema.switches, id) && targets().every((t) => !t[id]);
    card.classList.toggle('off', off);
  }
  $('range-nightPower').closest('.control').hidden = profiles[1].night !== 1;
  $('compare').querySelector('span').textContent = compare ? '返回调节值' : '对照基准';
  $('compare').setAttribute('aria-pressed', String(compare));
  $('reset').querySelector('span').textContent = indices().every((i) => undo[i]) ? '撤销恢复' : '恢复基准';
  $('load').title = '导入' + labels[scope] + '配置';
  $('reset').title = '仅影响当前编辑范围 · ' + labels[scope];
  $('hint').textContent = compare
    ? '手机正在显示基准，点击「返回调节值」退出。'
    : '拖动滑杆实时预览，双击还原单项。';
}
function visiblePanels() {
  return cards
    .filter(({ card }) => !card.hidden && !card.closest('.family').hidden)
    .map(({ card }) => card.querySelector('details'));
}
function updateFold() {
  $('fold').textContent = visiblePanels().every((d) => d.open) ? '全部收起' : '全部展开';
}
function showCategory(id) {
  category = id;
  for (const [key, section] of sectionNodes) section.hidden = id !== 'all' && id !== key;
  for (const btn of $('categories').children) btn.setAttribute('aria-pressed', String(btn.dataset.group === id));
  updateFold();
}
for (const block of blocks(schema)) makeCard(block);
for (const { id, title, pairs } of [...sections, { id: 'all', title: '全部' }]) {
  const button = document.createElement('button');
  button.textContent = title;
  button.dataset.group = id;
  button.onclick = () => showCategory(id);
  $('categories').append(button);
  if (!pairs) continue;
  const section = document.createElement('section');
  section.className = 'family';
  section.setAttribute('aria-label', title);
  sectionNodes.set(id, section);
  for (const pair of pairs) {
    const row = document.createElement('div');
    row.className = 'pair';
    for (const name of pair) {
      const { card } = cards.find((b) => b.id === name);
      card.querySelector('details').addEventListener('toggle', updateFold);
      row.append(card);
    }
    section.append(row);
  }
  $('cards').append(section);
}
$('fold').onclick = () => {
  const panels = visiblePanels();
  const open = panels.some((d) => !d.open);
  for (const d of panels) d.open = open;
  updateFold();
};
showCategory(category);
paint();
document.querySelectorAll('#themes button').forEach(
  (el, i) =>
    (el.onclick = () => {
      if (scope === i) return;
      // A comparison ends when the editing scope changes.
      if (compare) {
        compare = false;
        sync();
      }
      scope = i;
      paint();
      updateFold();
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
  const restore = indices().every((i) => undo[i]);
  for (const i of indices()) {
    copies[i].clear();
    const old = profiles[i];
    profiles[i] = restore ? undo[i] : { ...baseline[i] };
    undo[i] = restore ? null : old;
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
    const requested = scope;
    const data = read(JSON.parse(await e.target.files[0].text()));
    if (requested !== scope) throw Error('编辑范围已切换，请重新导入');
    edit(() => {
      for (const i of indices()) {
        copies[i].clear();
        profiles[i] = data[i];
      }
    });
    notice(scope === 2 ? '已导入两套参数' : '已导入' + labels[scope] + '参数');
  } catch (err) {
    notice(err.message);
  }
  e.target.value = '';
};
status(initial);
setInterval(poll, 650);
