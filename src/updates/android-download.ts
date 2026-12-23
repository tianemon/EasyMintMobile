import { useSyncExternalStore } from 'react';
import { Alert, Linking, Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import type { AndroidUpdater } from '../../modules/android-updater';
import { createDownloadController } from './download-controller';

const native = Platform.OS === 'android' ? requireOptionalNativeModule<AndroidUpdater>('AndroidUpdater') : null;
export const androidDownloader = createDownloadController(native, url => {
  void Linking.openURL(url).catch(() => Alert.alert('无法打开下载链接'));
});
export function useAndroidDownload() {
  return useSyncExternalStore(androidDownloader.subscribe, androidDownloader.getSnapshot, androidDownloader.getSnapshot);
}
