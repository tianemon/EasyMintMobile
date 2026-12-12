/**
 * 附件的格式与大小口径 —— 桌面端 `app/shared/mintbot-attachments.ts` 的镜像。
 *
 * 主机侧 `uploadedAttachment` 也会校验（`attachmentFormat` + `snapshot`），但手机端先在本地拦一遍：
 * 用户选了 4MB 以上的图，等到主机报错再回来已经是一两秒后的事，而且错误文案是主机给的。
 *
 * 口径比想象的严：图片只有 png/jpg/jpeg/webp 且单张 ≤ 4MB；XLSX 单个 ≤ 4MB，普通文本单个 ≤ 16KB。
 */

export const attachmentCount = 6;

const imageTypes: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
export const imageExtensions = Object.keys(imageTypes);
export const textExtensions = ['txt', 'md', 'csv', 'tsv', 'json', 'jsonl', 'log', 'yaml', 'yml', 'xml', 'html', 'css', 'js', 'ts', 'tsx', 'py', 'sql', 'toml', 'ini'];

export type AttachmentFormat = { mime?: string; workbook?: true; limit: number };

export function checkAttachmentCount(count: number): void {
  if (count > attachmentCount) throw new Error('最多添加 6 个附件。');
}

/**
 * `kind` 只在调用方明确知道是「图片」还是「文件」时才传（桌面端从选择器的入口带下来）；
 * 手机端两个入口分开，这里也照传，错误文案才能对得上。
 */
export function attachmentFormat(name: string, type = '', kind?: 'image' | 'file'): AttachmentFormat {
  const dot = name.lastIndexOf('.');
  const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  if (extension === 'xlsx' && kind !== 'image' && !type.toLowerCase().startsWith('image/')) {
    return { workbook: true as const, mime: undefined, limit: 4 * 1024 * 1024 };
  }
  const mime = Object.prototype.hasOwnProperty.call(imageTypes, extension) ? imageTypes[extension]
    : Object.values(imageTypes).find((value) => value === type.toLowerCase());
  if ((kind === 'image' || type.startsWith('image/')) && !mime) throw new Error('请选择支持的图片文件。');
  if ((kind === 'file' && mime) || (!mime && !textExtensions.includes(extension))) {
    throw new Error(kind === 'file' ? '请选择 TXT、Markdown、CSV、JSON 等支持的文档' : '请选择支持的图片或文档');
  }
  return { mime, limit: mime ? 4 * 1024 * 1024 : 16 * 1024 };
}

export function checkAttachmentSize(size: number, format: AttachmentFormat): void {
  if (format.workbook && size > format.limit) throw new Error('单个 XLSX 不能超过 4 MB');
  if (size > format.limit) throw new Error(format.mime ? '单张图片不能超过 4 MB。' : '单个文档不能超过 16 KB');
}

/** base64 字符串的解码字节数（不算填充）：选完文件先按这个数本地拦大小。 */
export function base64Bytes(data: string): number {
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  return Math.floor((data.length * 3) / 4) - padding;
}
