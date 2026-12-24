import * as FileSystem from 'expo-file-system/legacy';
import { toByteArray } from 'base64-js';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import MiBoLinkNative from '../../modules/mibo-link';

export const exportDelivery = (uri:string,name:string) => Platform.OS === 'android' ? MiBoLinkNative.saveDownloadedFile(uri,name) : shareDelivery(uri,name);
export const previewWithViewer = (uri:string,name:string) => Platform.OS === 'android' ? MiBoLinkNative.previewDownloadedFile(uri,name) : Promise.resolve(false);

/** 主机 `open-delivery` 在 headless 下的返回（文件 ≤ 20MB 才给）。 */
export type Delivery = { name: string; base64?: string; uri?: string };

const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif'];
const TEXT_EXTENSIONS = ['txt', 'md', 'csv', 'tsv', 'json', 'jsonl', 'log', 'yaml', 'yml', 'xml', 'css', 'js', 'ts', 'tsx', 'py', 'sql', 'toml', 'ini'];

/** 能在手机上直接看的就预览，其余走系统分享。 */
export function deliveryKind(name: string): 'image' | 'html' | 'text' | 'other' {
  const dot = name.lastIndexOf('.');
  const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  if (extension === 'html' || extension === 'htm') return 'html';
  if (IMAGE_EXTENSIONS.includes(extension)) return 'image';
  return TEXT_EXTENSIONS.includes(extension) ? 'text' : 'other';
}

/** 落盘到缓存目录（系统会自己清），返回本地 uri。 */
export async function saveDelivery(delivery: Delivery): Promise<string> {
  if(delivery.uri) return delivery.uri;
  if(typeof delivery.base64 !== 'string') throw new Error('文件内容不可用。');
  const directory = FileSystem.cacheDirectory;
  if (!directory) throw new Error('手机存储不可用。');
  // 文件名来自主机，只留 basename 与安全字符：路径分隔符会让我们写到目录外面去
  const safe = delivery.name.replace(/[^\w.\-一-龥]+/g, '_').slice(-80) || 'delivery';
  const uri = `${directory}mibo-${Date.now()}-${safe}`;
  await FileSystem.writeAsStringAsync(uri, delivery.base64, { encoding: FileSystem.EncodingType.Base64 });
  return uri;
}

// HTML needs the complete document, including closing tags and inline scripts.
export function readDeliveryHtml(uri: string): Promise<string> {
  return FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.UTF8 });
}

// Only the inline preview is bounded. Saving still exports the original cached file.
const previewBytes = 64 * 1024;
export async function readDeliveryText(uri: string): Promise<{ text: string; truncated: boolean }> {
  const encoded = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64, position: 0, length: previewBytes + 1,
  });
  const bytes = toByteArray(encoded);
  const truncated = bytes.length > previewBytes;
  // In streaming mode a partial final UTF-8 character is held, not replaced by �.
  const text = new TextDecoder().decode(bytes.subarray(0, previewBytes), { stream: truncated });
  return { text, truncated };
}

/** 系统分享面板；不可用时返回 false，让调用方给一句话而不是静默失败。 */
export async function shareDelivery(uri: string, name: string): Promise<boolean> {
  if (!(await Sharing.isAvailableAsync())) return false;
  await Sharing.shareAsync(uri, { dialogTitle: name });
  return true;
}
