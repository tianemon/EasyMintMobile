export type UpdateDownload = {
  version: string;
  url: string;
  size: number;
  sha256: string;
  assetId?: string;
  wifiOnly: boolean;
  phase: 'waiting' | 'downloading' | 'verifying' | 'ready' | 'failed';
  bytes: number;
  message?: string | null;
};

export type UpdateDownloadState = {
  autoDownload: boolean;
  download: UpdateDownload | null;
};

export interface AndroidUpdater {
  state(): Promise<UpdateDownloadState>;
  start(version: string, url: string, size: number, sha256: string, assetId: string, wifiOnly: boolean): Promise<UpdateDownloadState>;
  cancel(): Promise<UpdateDownloadState>;
  setAutoDownload(enabled: boolean): Promise<UpdateDownloadState>;
  install(): Promise<'permission' | 'opened'>;
}
