import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync } from 'expo-audio';
import { File } from 'expo-file-system';
import { fetch } from 'expo/fetch';
import * as FileSystem from 'expo-file-system/legacy';
import VoiceRecorder from '../../modules/voice-recorder';
import type { VoiceRecording } from '../../modules/voice-recorder';
import { loadVoiceKey } from '../security/voice-key-store';

/**
 * 语音输入：录音（本地模块，16kHz 单声道 16bit WAV）→ DeepSeek ASR → 文本。
 *
 * 与桌面端 `voice-input.ts` 同一口径（同一个服务、同样的 WAV 格式、同样 60 秒上限），
 * 区别只在密钥：桌面用电脑自己的，这里用手机自己的（设置 → 语音输入）。
 */
const ASR_URL = 'https://api.deepseek.com/v1/tools/asr';
const TRANSCRIBE_TIMEOUT_MS = 60_000;

export type VoicePhase = 'idle' | 'preparing' | 'recording' | 'transcribing';

async function ensurePermission(): Promise<void> {
  const current = await getRecordingPermissionsAsync();
  if (current.granted) return;
  const asked = await requestRecordingPermissionsAsync();
  if (!asked.granted) throw new Error('还没有录音权限。');
}

/** 开始录音；已经在录会以「已经在录音」拒绝。 */
export async function startRecording(): Promise<void> {
  await ensurePermission();
  await VoiceRecorder.start();
}

/** 停止并拿到 WAV；调用方用完要 `discardRecording` 删掉。 */
export async function stopRecording(): Promise<VoiceRecording> {
  return VoiceRecorder.stop();
}

export function cancelRecording(): Promise<void> {
  return VoiceRecorder.cancel();
}

export async function discardRecording(recording: VoiceRecording): Promise<void> {
  try { await FileSystem.deleteAsync(recording.uri, { idempotent: true }); } catch { /* 缓存目录会自己清 */ }
}

/**
 * 把录音交给 ASR。错误一律翻成一句话（桌面端 `voice-input.ts` 的状态码分流同款）。
 */
export async function transcribeRecording(recording: VoiceRecording): Promise<string> {
  const key = await loadVoiceKey();
  if (!key) throw new Error('还没有配置语音识别密钥，去设置里填一个。');
  const form = new FormData();
  // Expo fetch serializes real File parts via bytes(); RN-only { uri, type, name } cannot be serialized.
  form.append('file', new File(recording.uri));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TRANSCRIBE_TIMEOUT_MS);
  try {
    const response = await fetch(ASR_URL, {
      method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form, signal: controller.signal,
    });
    if (!response.ok) throw new Error(asrError(response.status));
    const body = await response.json() as { text?: unknown } | null;
    if (typeof body?.text !== 'string') throw new Error('识别服务不可用。');
    return body.text.trim();
  } catch (reason) {
    if (controller.signal.aborted || (reason instanceof Error && reason.name === 'AbortError')) throw new Error('识别超时，请重试。');
    if (reason instanceof TypeError) throw new Error('网络不可用，无法识别语音。');
    throw reason instanceof Error ? reason : new Error(String(reason));
  } finally {
    clearTimeout(timer);
  }
}

function asrError(status: number): string {
  switch (status) {
    case 400: case 413: return '录音无效，请重录。';
    case 401: case 403: return '语音识别密钥无效或已过期。';
    case 402: return '语音识别账户余额不足。';
    case 408: case 504: return '识别超时，请重试。';
    case 429: case 503: return '识别服务繁忙，请稍后再试。';
    default: return '识别服务不可用。';
  }
}
