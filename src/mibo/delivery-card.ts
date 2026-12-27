/** Presentation only: unknown types remain downloadable. */
export function deliveryLabel(path: string) {
  const name = path.split(/[\\/]/).filter(Boolean).at(-1) || '文件';
  const extension = name.match(/\.([a-z0-9]{1,12})$/i)?.[1]?.toUpperCase();
  return { name, type: extension ? extension + ' 文件' : '文件' };
}

/** Share concurrent work only within one scope. Failed and completed entries are released. */
export function singleFlight<T>() {
  const pending = new Map<string, Promise<T>>();
  return (id: string, run: () => Promise<T>): Promise<T> => {
    const existing = pending.get(id);
    if (existing) return existing;
    const promise = Promise.resolve().then(run).finally(() => pending.delete(id));
    pending.set(id, promise);
    return promise;
  };
}

/** Metadata only: never fetch the file to discover its size. */
export function deliverySize(bytes?: number): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '大小未知';
  if (bytes < 1024) return `${Math.floor(bytes)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024, index = 0;
  while (value >= 1024 && index < units.length - 1) { value /= 1024; index++; }
  return `${Number(value.toFixed(1))} ${units[index]}`;
}


export function isPhotoAttachment(path: string): boolean {
  return /\.(?:png|jpe?g|webp|gif|heic|heif|avif|bmp)$/i.test(path);
}
