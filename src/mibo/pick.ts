import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { File, Paths } from 'expo-file-system';
import { attachmentFormat, base64Bytes, checkAttachmentCount, checkAttachmentSize } from './attachments';


/** 待上传的附件：`data` 是 base64（主机侧 `mibo-host.ts` 会转成 ArrayBuffer）。 */
export type PickedFile = { name: string; type: string; data: string; kind: 'image' | 'file'; pastedText?: true };

/**
 * 从相册选图片。
 *
 * 用系统照片选择器（Android 13+ 不需要存储权限）；`base64: true` 让它直接把像素带回来，
 * 省掉再读一遍文件。`quality: 1` 不压缩——压缩会把 4MB 以内的图压到看不出原样。
 */
export async function pickImages(): Promise<PickedFile[]> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'], allowsMultipleSelection: true, base64: true, quality: 1,
  });
  if (result.canceled) return [];
  return result.assets
    .filter((asset) => !!asset.base64)
    .map((asset) => ({
      // 相册里的图可能没有文件名：主机按扩展名判格式，没有就补一个能过校验的名字
      name: asset.fileName || `image-${Date.now()}.${extensionOf(asset.mimeType) ?? 'jpg'}`,
      type: asset.mimeType ?? 'image/jpeg',
      data: asset.base64!,
      kind: 'image' as const,
    }));
}

// Some Android file providers mark Markdown or CSV as generic binary. Keep
// their entries selectable, then validate the extension before reading bytes.
const DOCUMENT_MIME_TYPES = [
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/*', 'application/json', 'application/xml', 'application/yaml',
  'application/x-yaml', 'application/toml', 'application/javascript', 'application/octet-stream',
];

export async function pickFiles(): Promise<PickedFile[]> {
  const result = await DocumentPicker.getDocumentAsync({
    type: DOCUMENT_MIME_TYPES, multiple: true, copyToCacheDirectory: true,
  });
  if (result.canceled) return [];
  const files: PickedFile[] = [];
  try {
    checkAttachmentCount(result.assets.length);
    for (const asset of result.assets) {
      const type = asset.mimeType ?? 'application/octet-stream';
      const format = attachmentFormat(asset.name, type, 'file');
      if (asset.size !== undefined) checkAttachmentSize(asset.size, format);
      const data = asset.base64 ?? await new File(asset.uri).base64();
      checkAttachmentSize(base64Bytes(data), format);
      files.push({name: asset.name, type, data, kind: 'file'});
    }
    return files;
  } finally {
    const cachePrefix = Paths.cache.uri.replace(/\/$/u, '') + '/';
    for (const asset of result.assets) {
      // Only remove the picker's local copy, never something from a provider.
      if (asset.uri.startsWith(cachePrefix)) {
        try { new File(asset.uri).delete(); } catch { /* the system may remove it first */ }
      }
    }
  }
}

function extensionOf(mimeType?: string): string | undefined {
  if (!mimeType) return undefined;
  const subtype = mimeType.split('/')[1];
  return subtype === 'jpeg' ? 'jpg' : subtype;
}
