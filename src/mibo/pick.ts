import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';

/** 待上传的附件：`data` 是 base64（主机侧 `mibo-host.ts` 会转成 ArrayBuffer）。 */
export type PickedFile = { name: string; type: string; data: string; kind: 'image' | 'file' };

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

/**
 * 选文本文件。
 *
 * 选择器放宽到所有类型：Android 上 `.md`/`.json` 常常被报成 `application/*`，只放行 text 类会让用户根本选不到它们。
 * 收不收由本地校验按扩展名说了算（`attachmentFormat(..., 'file')`），错误文案也据此给。
 */
export async function pickFiles(): Promise<PickedFile[]> {
  const result = await DocumentPicker.getDocumentAsync({
    type: '*/*', multiple: true, copyToCacheDirectory: true, base64: true,
  });
  if (result.canceled) return [];
  return result.assets
    .filter((asset) => !!asset.base64)
    .map((asset) => ({ name: asset.name, type: asset.mimeType ?? 'application/octet-stream', data: asset.base64!, kind: 'file' as const }));
}

function extensionOf(mimeType?: string): string | undefined {
  if (!mimeType) return undefined;
  const subtype = mimeType.split('/')[1];
  return subtype === 'jpeg' ? 'jpg' : subtype;
}
