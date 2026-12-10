import * as FileSystem from 'expo-file-system/legacy';
import ShareIntent from '../../modules/share-intent';
import type { SharedContent, SharedImage } from '../../modules/share-intent';
import type { PickedFile } from '../mibo/pick';

/** 读走一次分享内容；没有就返回 null。 */
export async function consumeShare(): Promise<SharedContent | null> {
  try { return await ShareIntent.consume(); } catch { return null; }
}

/**
 * 把分享过来的图片读成待上传的附件。
 *
 * `content://` 在 Android 上能直接读；文件名由原生从内容提供方取，取不到就按类型补一个能过校验的扩展名。
 */
export async function readSharedImages(images: SharedImage[]): Promise<PickedFile[]> {
  const files: PickedFile[] = [];
  for (const image of images) {
    const data = await FileSystem.readAsStringAsync(image.uri, { encoding: FileSystem.EncodingType.Base64 });
    files.push({ name: withImageExtension(image.name, image.type), type: image.type, data, kind: 'image' });
  }
  return files;
}

function withImageExtension(name: string, type: string): string {
  if (/\.(png|jpe?g|webp)$/i.test(name)) return name;
  const subtype = type.split('/')[1];
  return `${name}.${subtype === 'jpeg' ? 'jpg' : subtype}`;
}
