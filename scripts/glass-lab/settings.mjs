// A controller-only gain. Phone profiles receive the two effective opacities.
export const lineLevelField = ['lineLevel', '总强度', 0, 200, 1, 100, '%'];

// Take a snapshot, so subsequent edits stay scoped to one theme.
export function maskedDark(light, opacity = 18) {
  return { ...light, night: 2, invert: 0, darkMask: opacity };
}

export function selectedThemes(scope) {
  if (scope === 2) return [0, 1];
  if (scope === 0 || scope === 1) return [scope];
  throw Error('无效的主题范围');
}

export function scopedProfiles(profiles, replacements, scope) {
  const next = [...profiles];
  for (const i of selectedThemes(scope)) next[i] = { ...replacements[i] };
  return next;
}

export function settings(schema) {
  const controls = [...schema.groups.flatMap((g) => g.fields), lineLevelField];
  const limits = new Map([
    ...controls.map(([k, , min, max]) => [k, [min, max]]),
    ...Object.keys(schema.switches).map((k) => [k, [0, 1]]),
    ...schema.modes.map(([k, min, max]) => [k, [min, max]]),
  ]);
  const defaults = Object.fromEntries([
    ...controls.map(([k, , , , , v]) => [k, v]),
    ...Object.entries(schema.switches).map(([k, v]) => [k, Number(v)]),
    ...schema.modes.map(([k, , , v]) => [k, v]),
  ]);
  const legacy = [defaults, { ...defaults, rim: Number(schema.darkRim) }];
  // Snapshot the chosen light and dark appearances. Do not change old import semantics.
  const baseline = validate(schema.reference.map((overrides) => ({ ...defaults, ...overrides })));
  function validate(profiles) {
    if (!Array.isArray(profiles) || profiles.length !== 2) throw Error('需要浅色和深色两套参数');
    return profiles.map((input) => {
      const clean = {};
      for (const [k, [min, max]] of limits) {
        const v = input?.[k];
        if (!Number.isFinite(v) || v < min || v > max) throw Error('参数超出范围 · ' + k);
        if (
          (Object.hasOwn(schema.switches, k) || ['night', 'distribution', 'invert', 'gatherRound'].includes(k)) &&
          !Number.isInteger(v)
        )
          throw Error('开关无效 · ' + k);
        clean[k] = v;
      }
      return clean;
    });
  }
  function read(obj) {
    if (obj?.type === 'mint-lab-1') {
      // A first-generation export has no directional edge controls.
      const keys = [
        'lines',
        'lineLevel',
        'shadowAdaptive',
        'darkMask',
        'railPull',
        ...schema.groups
          .filter((g) => ['lines', 'geometry', 'gather', 'classic', 'faces', 'chroma'].includes(g.id))
          .flatMap((g) => g.fields.map(([k]) => k)),
      ];
      const extra = Object.fromEntries(keys.map((k) => [k, defaults[k]]));
      return validate(obj.profiles.map((p) => ({ ...extra, ...p })));
    }
    if (obj?.type !== 'em-flat-1') throw Error('请选择玻璃调试台导出的 JSON 文件');
    const { cfg, inversion, profiles } = obj;
    return validate(
      legacy.map((d, i) => {
        const v = {
          ...d,
          ...profiles[i],
          flat: +(cfg.flat * 100).toFixed(6),
          gain: cfg.gain,
          shine: cfg.shine,
          angle: +((cfg.angle * 180) / Math.PI).toFixed(5),
          ior: cfg.ior,
          curvature: cfg.curvature,
          distribution: cfg.uniform ? (cfg.axes ? 2 : 1) : 0,
        };
        for (const k of Object.keys(schema.switches)) {
          if (k !== 'lines') v[k] = Number(i && k === 'rim' ? obj.darkRim : cfg[k]);
        }
        if (i) {
          v.night = Number(inversion.night);
          v.nightPower = inversion.power;
          v.invert = inversion.enabled ? ['off', 'tone', 'both', 'mirror'].indexOf(inversion.mode) : 0;
        }
        return v;
      }),
    );
  }
  // The app keeps the actual component geometry. Numeric mirror is applied only on transmission.
  function wire(profiles) {
    const result = validate(profiles);
    for (const profile of result) {
      const level = profile.lineLevel / 100;
      profile.whiteLine = Math.min(100, profile.whiteLine * level);
      profile.blackLine = Math.min(100, profile.blackLine * level);
      delete profile.lineLevel;
    }
    const d = result[1];
    if (d.invert === 3)
      for (const k of ['flat', 'gain', 'shine', 'angle', 'ior', 'curvature']) {
        const [min, max] = k === 'ior' ? [1, 1.8] : limits.get(k);
        d[k] = Math.min(max, Math.max(min, min + max - d[k]));
      }
    return result;
  }
  return { baseline, limits, validate, wire, read };
}

// One home for each device field. The combined refraction control replaces
// the two multipliers used by older files, without rewriting them on load.
// Fixed neighbours, independent of which fine panels are expanded.
export const sections = [
  {
    id: 'light',
    title: '边缘光影',
    pairs: [
      ['focus', 'contact'],
      ['faces', 'lines'],
      ['shade', 'rim'],
    ],
  },
  {
    id: 'optics',
    title: '形态与折射',
    pairs: [
      ['surface', 'geometry'],
      ['bend', 'classic'],
      ['gather', 'color'],
    ],
  },
  {
    id: 'finish',
    title: '表面与环境',
    pairs: [
      ['highlights', 'spill'],
      ['frosted', 'dark'],
    ],
  },
];
export const responseKeys = { focus: 'adaptive', contact: 'shadowAdaptive' };
export function blocks(schema) {
  const rest = (id) =>
    schema.groups
      .find((g) => g.id === id)
      .fields.map((f) => f[0])
      .filter((k) => k !== id + 'Strength');
  const group = (id, icon) => {
    const { title, fields } = schema.groups.find((g) => g.id === id);
    return { id, name: title, icon, key: fields[0][0], items: fields.slice(1).map((f) => f[0]) };
  };
  return [
    group('classic', 'Aperture'),
    group('geometry', 'Cylinder'),
    group('gather', 'Focus'),
    {
      id: 'surface',
      name: '玻璃形态',
      icon: 'Shapes',
      key: 'flat',
      label: '平面占比',
      items: ['curvature', 'angle', 'distribution'],
    },
    {
      id: 'bend',
      name: '折射',
      icon: 'Waves',
      key: 'refraction',
      label: '总倍率',
      items: ['ior', ...rest('bend')],
    },
    {
      id: 'color',
      name: '色散',
      icon: 'Blend',
      key: 'dispersion',
      label: '分色强度',
      items: ['colorWidth', ...rest('chroma')],
    },
    {
      ...group('faces', 'Move'),
      items: [
        'inGlowTop',
        'outShadeTop',
        'inGlowBottom',
        'outShadeBottom',
        'inGlowLeft',
        'outShadeLeft',
        'inGlowRight',
        'outShadeRight',
      ],
    },
    { id: 'shade', name: '内部明暗', icon: 'Contrast', key: 'shadeStrength', items: rest('shade') },
    {
      id: 'focus',
      name: '内柔光',
      icon: 'Sun',
      key: 'focusStrength',
      items: ['adaptive', ...rest('focus'), 'softClip'],
    },
    { id: 'contact', name: '外阴影', icon: 'Layers', key: 'contactStrength', items: rest('contact') },
    {
      id: 'lines',
      name: '边缘细线',
      icon: 'Scan',
      key: 'lineLevel',
      items: ['whiteLine', 'blackLine', 'whiteWidth', 'blackWidth', 'lineFade'],
    },
    { id: 'rim', name: '边缘反射', icon: 'Eclipse', key: 'rimStrength', items: rest('rim') },
    { id: 'frosted', name: '磨砂', icon: 'Droplets', key: 'blur', label: '背景模糊', items: ['frost'] },
    {
      id: 'highlights',
      name: '表面高光',
      icon: 'Sparkles',
      key: 'shine',
      label: '反光强度',
      items: ['box', 'boxStrength', ...rest('box'), 'spark', 'sparkStrength', ...rest('spark')],
    },
    { id: 'spill', name: '外部焦散', icon: 'Lightbulb', key: 'spillStrength', items: rest('spill') },
    { id: 'dark', name: '深色材质', icon: 'Moon', key: 'darkMask', items: ['night', 'nightPower', 'invert'], dark: true },
  ];
}
export function displayValue(p, k) {
  if (k === 'refraction') return +(p.gain * p.bendStrength).toFixed(4);
  return p[k];
}
export function setValue(p, k, v) {
  if (k === 'refraction') {
    // Keep the original factorization where possible for legacy exports.
    if (!p.bendStrength || v > 2.2 * p.bendStrength) p.bendStrength = Math.max(1, Math.min(9, v / 2.2));
    p.gain = Math.min(2.2, v / p.bendStrength);
  } else p[k] = v;
}

// Probe geometry belongs to the current session, not the saved glass material.
export const defaultProbe = { visible: 1, circle: 0, width: 168, diameter: 96, reset: 0 };
export function validateProbe(value) {
  const limits = { visible: [0, 1], circle: [0, 1], width: [104, 336], diameter: [44, 240], reset: [0, 1000000] };
  return Object.fromEntries(
    Object.entries(limits).map(([key, [min, max]]) => {
      const n = value?.[key];
      if (!Number.isInteger(n) || n < min || n > max) throw Error('试镜参数无效 · ' + key);
      return [key, n];
    }),
  );
}

// The web reference had a 2.5 dp blur and separate dispersion support.
// Fit its rays to the current component instead of changing its actual bounds.
export function applyExample(p, name) {
  const neutral = {
    bend: 1,
    bendWidth: 1,
    bendX: 1,
    bendY: 1,
    bendEnds: 0,
    bendStrength: 1,
    gain: 2.2,
    centerZoom: 1,
    glassDepth: 1,
    convergence: 0,
    gatherRound: 1,
    classicMix: 0,
    invert: 0,
  };
  if (name === 'fan')
    Object.assign(p, neutral, {
      ior: 1.95,
      curveRise: 0.76,
      bevelRatio: 0.16,
      rayWidth: 2.15,
      rayTravel: 0.76,
      edgeBend: 0.4,
      classicMix: 100,
      blur: 1.2,
      dispersion: 1,
      colorWidth: 1.5,
      edgeChroma: 1,
      chromaFall: 1,
      chromaGap: 0,
    });
  if (name === 'gather')
    Object.assign(p, neutral, {
      blur: 0.8,
      convergence: 82,
      sampleReach: 0.95,
      compressionPower: 2.1,
      ior: 1.655,
      curvature: 0.988,
      bevelRatio: 0.115,
      curveRise: 0.52,
      dispersion: 1,
      colorWidth: 1,
      edgeChroma: 1,
      chromaFall: 1,
      chromaGap: 0,
    });
  if (name === 'split')
    Object.assign(p, {
      bend: 1,
      dispersion: 3.6,
      colorWidth: 1.8,
      edgeChroma: 1.55,
      chromaFall: 0.8,
      chromaGap: 0.75,
      blur: 1.2,
    });
  if (name === 'faces')
    Object.assign(p, {
      distribution: 2,
      faceMix: 100,
      adaptive: 1,
      shadowAdaptive: 1,
      contact: 1,
      focus: 1,
      contactStrength: p.contactStrength || 1,
      focusStrength: p.focusStrength || 1,
      inGlowTop: 1,
      inGlowBottom: 1,
      inGlowLeft: 0,
      inGlowRight: 0,
      outShadeTop: 0,
      outShadeBottom: 0,
      outShadeLeft: 1,
      outShadeRight: 1,
    });
}
