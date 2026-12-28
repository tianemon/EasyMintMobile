type ProviderRow = {
  name?: string;
  model?: string;
  authType?: 'api_key' | 'oauth';
  /** Current host reports presence separately from the write-only secret. */
  keyConfigured?: boolean;
  keyLength?: number;
  [field: string]: unknown;
};
export type HostModelProviders = { current: string | null; revision: string; configs: Record<string, ProviderRow> };

export function modelKeyChange(base: HostModelProviders, id: string, draft: string): HostModelProviders {
  const key = draft.trim();
  if (!base.revision || !Object.hasOwn(base.configs, id) || base.configs[id]?.authType === 'oauth') {
    throw new Error('当前供应商不支持在此修改 API Key。');
  }
  if (!/^[\x21-\x7e]{1,512}$/u.test(key)) throw new Error('请输入完整的 API Key，不要包含空格或换行。');
  const configs = Object.fromEntries(Object.entries(base.configs).map(([provider, row]) => {
    const { keyConfigured: _displayOnly, keyLength: _length, ...fields } = row;
    return [provider, { ...fields, apiKey: provider === id ? key : "" }];
  }));
  return { current: base.current, revision: base.revision, configs };
}
