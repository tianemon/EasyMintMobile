export function settings(schema) {
  const controls = schema.groups.flatMap((g) => g.fields);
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
  const baseline = [defaults, { ...defaults, rim: Number(schema.darkRim) }];
  function validate(profiles) {
    if (!Array.isArray(profiles) || profiles.length !== 2) throw Error('需要浅色和深色两套参数');
    return profiles.map((input) => {
      const clean = {};
      for (const [k, [min, max]] of limits) {
        const v = input?.[k];
        if (!Number.isFinite(v) || v < min || v > max) throw Error('参数超出范围 · ' + k);
        if (
          (Object.hasOwn(schema.switches, k) || ['night', 'distribution', 'invert'].includes(k)) &&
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
      const keys = ['lines', ...schema.groups.find(g => g.id === 'lines').fields.map(([k]) => k)];
      const extra = Object.fromEntries(keys.map(k => [k, defaults[k]]));
      return validate(obj.profiles.map(p => ({ ...extra, ...p })));
    }
    if (obj?.type !== 'em-flat-1') throw Error('请选择玻璃调试台导出的 JSON 文件');
    const { cfg, inversion, profiles } = obj;
    return validate(
      baseline.map((d, i) => {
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
    const d = result[1];
    if (d.invert === 3)
      for (const k of ['flat', 'gain', 'shine', 'angle', 'ior', 'curvature']) {
        const [min, max] = limits.get(k);
        d[k] = Math.min(max, Math.max(min, min + max - d[k]));
      }
    return result;
  }
  return { baseline, limits, validate, wire, read };
}
