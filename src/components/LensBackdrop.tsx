import { useLayoutEffect, useState } from 'react';
import type { PropsWithChildren, RefObject } from 'react';
import { findNodeHandle, Platform, StyleSheet, type ViewInstance } from 'react-native';
import type { ViewProps } from 'react-native';
import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';

export const materialGlass = Platform.OS === 'android' && Number(Platform.Version) >= 33;
export const liveGlass = materialGlass &&
  requireOptionalNativeModule<{ glassLab?: boolean }>('MintLens')?.glassLab === true;

const Lens = Platform.OS === 'android' && Number(Platform.Version) >= 33 && requireOptionalNativeModule('MintLens')
  ? requireNativeViewManager<ViewProps & { radius: number; targetTag: number; railHeight?: number; labOutset?: number; freezeSampling?: boolean; selection?: boolean; bottomTab?: boolean; chatSurface?: boolean; composerOptics?: boolean; composerContour?: boolean; opticsTheme?: string }>('MintLens')
  : null;

export const hasNativeLens = Lens !== null;

const CastShade = hasNativeLens
  ? requireNativeViewManager<ViewProps & { radius: number; lightGlass: boolean; bottomOutset: number; topOutset: number }>('MintLens', 'CastShade')
  : null;

// A 31% bevel casts over 49% of its width. The dark composer keeps its old offsets.
export function GlassShade({ radius, light }: { radius: number; light: boolean }) {
  const upper = materialGlass ? 26 : light ? Math.ceil(radius * 0.31 * 0.49) + 1 : 1;
  const lower = materialGlass ? 26 : light ? upper : 8;
  return CastShade ? <CastShade pointerEvents="none" radius={radius} lightGlass={light} bottomOutset={lower} topOutset={upper}
    style={[StyleSheet.absoluteFill, { opacity: materialGlass || light ? 1 : 0.35, top: -upper, bottom: -lower, left: -upper, right: -upper }]} /> : null;
}

export function LensBackdrop({ radius, target, selection, bottomTab, railHeight, labOutset, chatSurface, composerOptics, composerContour, opticsTheme, freezeSampling, children }: PropsWithChildren<{ radius: number; railHeight?: number; labOutset?: number; selection?: boolean; bottomTab?: boolean; chatSurface?: boolean; composerOptics?: boolean; composerContour?: boolean; opticsTheme?: string; freezeSampling?: boolean; target?: RefObject<ViewInstance | null> }>) {
  const [targetTag, setTargetTag] = useState<number | null>(null);
  useLayoutEffect(() => {
    setTargetTag(target?.current ? findNodeHandle(target.current) ?? null : null);
  }, [target]);
  return Lens && targetTag !== null
    ? <Lens pointerEvents="none" radius={radius} selection={selection ?? false} bottomTab={bottomTab ?? false} chatSurface={chatSurface ?? false} composerOptics={composerOptics ?? false} composerContour={composerContour ?? false} opticsTheme={opticsTheme} freezeSampling={freezeSampling ?? false} targetTag={targetTag}
      {...(materialGlass && railHeight ? { railHeight } : {})}
      {...(labOutset ? { labOutset } : {})}
      style={labOutset ? { position: 'absolute', top: -labOutset, bottom: -labOutset, left: -labOutset, right: -labOutset } : StyleSheet.absoluteFill} />
    : <>{children}</>;
}
