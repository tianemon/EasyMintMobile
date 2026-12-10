import { type NativeModule, requireNativeModule } from 'expo-modules-core';

/** 别的 App 分享过来的一张图：`uri` 是 content:// ，名字与类型由原生从内容提供方读出来。 */
export type SharedImage = { uri: string; name: string; type: string };
export type SharedContent = { text?: string; images: SharedImage[] };

declare class ShareIntentModule extends NativeModule {
  /** 读走当前分享意图并把它清掉（不清的话每次回到前台都会重复导入）。没有分享返回 null。 */
  consume(): Promise<SharedContent | null>;
}

export default requireNativeModule<ShareIntentModule>('ShareIntent');
