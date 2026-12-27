import { showDialog } from '../components/dialogs';
import { useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { nativeApplicationVersion } from 'expo-application';
import * as SecureStore from 'expo-secure-store';
import { supportedCpuArchitectures } from 'expo-device';
import { canCheckAndroidStableUpdate, fetchAndroidUpdate, type AndroidUpdate } from './android-release';
import { androidDownloader } from './android-download';

const checkKey = 'easymint.android-release.checked';
const promptKey = 'easymint.android-release.prompt';
const day = 86_400_000;
const recent = (timestamp: number, interval: number) => timestamp > 0 && Date.now() >= timestamp && Date.now() - timestamp < interval;

// Official EasyMint-v*.apk builds target arm64-v8a only.
const compatible = supportedCpuArchitectures?.includes('arm64-v8a') === true;
export const androidStableUpdatesEnabled = canCheckAndroidStableUpdate(nativeApplicationVersion);
async function checkRelease(controller: AbortController) {
  const timer = setTimeout(() => controller.abort(), 15_000);
  try { return await fetchAndroidUpdate(nativeApplicationVersion, fetch, controller.signal); }
  finally { clearTimeout(timer); }
}

export function openAndroidUpdate(update: AndroidUpdate) {
  void androidDownloader.start(update);
}

type ManualResult = 'ready' | 'checking' | 'current' | 'failed' | 'unsupported' | AndroidUpdate;

/** 手动检查绕过自动检查间隔，离开页面就取消请求。 */
export function useManualAndroidUpdate() {
  const [result, setResult] = useState<ManualResult>('ready');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, []);
  async function check(automatic = false) {
    if (pending.current || Platform.OS !== 'android' || !androidStableUpdatesEnabled) return;
    if (!compatible) { setResult('unsupported'); return; }
    const controller = new AbortController();
    pending.current = controller;
    setResult('checking');
    const update = await checkRelease(controller);
    if (pending.current !== controller) return;
    pending.current = null;
    setResult(update === undefined ? 'failed' : update ?? 'current');
    if (automatic && update) {
      await androidDownloader.refresh();
      void androidDownloader.start(update, true);
    }
    if (update !== undefined) {
      void SecureStore.setItemAsync(checkKey, String(Date.now())).catch(() => {});
    }
  }
  return { result, check };
}

export function useAndroidUpdate(ready: boolean) {
  const lastAttempt = useRef(0);
  useEffect(() => {
    if (!ready || Platform.OS !== 'android' || !androidStableUpdatesEnabled || !compatible) return;
    let closed = false, busy = false;
    let controller: AbortController | undefined;
    const active = () => !closed && AppState.currentState === 'active';
    async function check() {
      if (!active() || busy || recent(lastAttempt.current, 3_600_000)) return;
      busy = true;
      try {
        const lastCheck = Number(await SecureStore.getItemAsync(checkKey));
        if (!active() || recent(lastCheck, day)) return;
        lastAttempt.current = Date.now();
        controller = new AbortController();
        const update = await checkRelease(controller);
        if (!active() || update === undefined) return;
        if (update) {
          await androidDownloader.refresh();
          if (!active()) return;
          const downloadState = androidDownloader.getSnapshot();
          if (!downloadState.download) {
            if (downloadState.autoDownload && androidDownloader.supported && update.sha256) {
              void androidDownloader.start(update, true);
            } else {
              const lastPrompt = await SecureStore.getItemAsync(promptKey);
              if (!active()) return;
              const [version, time] = (lastPrompt ?? '').split('|');
              if (version !== update.version || !recent(Number(time), 7 * day)) {
                showDialog(`EasyMint ${update.version} 可更新`, undefined, [
                  { text: '稍后', style: 'cancel' },
                  { text: '下载更新', onPress: () => openAndroidUpdate(update) },
                ]);
                await SecureStore.setItemAsync(promptKey, `${update.version}|${Date.now()}`);
              }
            }
          }
        }
        await SecureStore.setItemAsync(checkKey, String(Date.now()));
      } catch { /* Optional check; never gate launch or pairing. */ }
      finally { busy = false; }
    }
    void check();
    const listener = AppState.addEventListener('change', state => { if (state === 'active') void check(); });
    return () => { closed = true; controller?.abort(); listener.remove(); };
  }, [ready]);
}
