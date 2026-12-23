import type { AndroidUpdater, UpdateDownloadState } from '../../modules/android-updater';
import type { AndroidUpdate } from './android-release';

export type DownloadView = UpdateDownloadState & {
  loaded: boolean;
  busy: boolean;
  visible: boolean;
  update?: AndroidUpdate;
  error?: string;
};

/** Single shared state for startup checks, the settings row and the progress dialog.
 * The native service persists the real job; React components can come and go. */
export function createDownloadController(native: AndroidUpdater | null, openBrowser: (url: string) => void) {
  let snapshot: DownloadView = { autoDownload: false, download: null, loaded: false, busy: false, visible: false };
  const listeners = new Set<() => void>();
  let pendingRefresh: Promise<void> | undefined;
  let operation = 0;

  function publish(patch: Partial<DownloadView>) {
    snapshot = { ...snapshot, ...patch };
    listeners.forEach(listener => listener());
  }

  function accept(state: UpdateDownloadState, showReady = true) {
    const ready = state.download?.phase === 'ready' &&
      (snapshot.download?.phase !== 'ready' || snapshot.download.version !== state.download.version);
    publish({
      ...state,
      loaded: true,
      ...(state.download && snapshot.update?.version !== state.download.version ? { update: state.download } : {}),
      ...(ready && showReady ? { visible: true } : {}),
    });
  }

  async function refresh() {
    if (!native || snapshot.busy) return;
    if (pendingRefresh) return pendingRefresh;
    const epoch = operation;
    const work = native.state().then(state => {
      if (epoch === operation && !snapshot.busy) accept(state);
    }).catch(() => {
      if (epoch === operation && !snapshot.busy) publish({ loaded: true, error: '无法读取更新下载状态，点按重试。' });
    });
    pendingRefresh = work;
    try { await work; } finally { if (pendingRefresh === work) pendingRefresh = undefined; }
  }

  async function perform(action: () => Promise<void>) {
    if (snapshot.busy) return;
    operation++;
    publish({ busy: true, error: undefined });
    try { await action(); }
    catch (error) {
      if (native) {
        try { accept(await native.state(), false); } catch { /* Keep the last known download state. */ }
      }
      publish({ error: error instanceof Error ? error.message : String(error), visible: true });
    } finally { publish({ busy: false }); }
  }

  async function start(update: AndroidUpdate, automatic = false) {
    if (automatic && (!native || !snapshot.autoDownload || !update.sha256)) return;
    if (!native || !update.sha256) {
      if (!automatic) openBrowser(update.url);
      return;
    }
    if (snapshot.busy || (automatic && snapshot.download)) return;
    publish({ update, visible: !automatic || snapshot.visible });
    await perform(async () => accept(await native.start(update.version, update.url, update.size, update.sha256!, update.assetId ?? '', automatic)));
  }

  return {
    supported: !!native,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    refresh,
    start,
    show: () => { publish({ visible: true }); void refresh(); },
    hide: () => publish({ visible: false }),
    cancel: () => native && perform(async () => accept(await native.cancel(), false)),
    setAutoDownload: (enabled: boolean) => native && perform(async () => accept(await native.setAutoDownload(enabled), false)),
    install: () => native && perform(async () => {
      try {
        const result = await native.install();
        if (result === 'permission') publish({ error: '允许 EasyMint 安装应用后，返回这里继续安装。' });
        else publish({ visible: false });
      } catch (error) {
        accept(await native.state(), false);
        throw error;
      }
    }),
    retry() {
      const update = snapshot.download ?? snapshot.update;
      if (update) return start(update);
      return refresh();
    },
    openBrowser() {
      const url = snapshot.download?.url ?? snapshot.update?.url;
      if (url) openBrowser(url);
    },
  };
}
