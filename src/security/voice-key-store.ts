import * as SecureStore from 'expo-secure-store';

/**
 * 语音输入（DeepSeek ASR）的密钥。
 *
 * 这是**手机自己的**密钥，只存本机、不与任何电脑同步——与电脑的供应商密钥无关，
 * 电脑那边也不会因为这里配了而改变任何东西。存法与配对凭证同类（SecureStore，仅本机解锁可用）。
 */
const KEY = 'easymint.voice-key.v1';
const OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

/** 密钥形状的最低要求：非空、不含空白（粘贴时最容易带进换行）、长度有界。 */
export function voiceKeyProblem(value: string): string | undefined {
  if (!value) return '密钥不能为空。';
  if (/\s/.test(value)) return '密钥里不能有空格或换行。';
  if (value.length > 256) return '密钥过长，请确认粘贴的是完整密钥。';
  return undefined;
}

export async function loadVoiceKey(): Promise<string> {
  try {
    return (await SecureStore.getItemAsync(KEY, OPTIONS)) ?? '';
  } catch {
    // 读不到（系统钥匙串异常）就当没配：不要因为读失败把界面卡在「已配置」
    return '';
  }
}

export async function saveVoiceKey(key: string): Promise<void> {
  await SecureStore.setItemAsync(KEY, key, OPTIONS);
}

export async function clearVoiceKey(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY, OPTIONS);
}
