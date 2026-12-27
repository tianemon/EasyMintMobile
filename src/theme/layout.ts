export const bottomTabs = [
  { key: 'mibo', label: 'MiBo' },
  { key: 'project', label: '项目' },
  { key: 'cloud-assets', label: '功能' },
] as const;

/**
 * 底部切换栏的内容高度（不含安全区：SafeAreaView 已经留过）。
 *
 * 栏本身是绝对定位、盖在页面内容上的——这样列表能滚到它下面，玻璃才有东西可模糊。
 * 因此各页的底部浮层与列表内边距要让开这段高度。
 */
export const tabCapsuleHeight = 52;
export const tabBottomGap = 12;
export const tabBarHeight = tabCapsuleHeight + tabBottomGap;
export const composerGap = 12;

// 从输入框上缘逐渐消隐，到下缘完全透明。弹出的菜单不应吞掉整段历史。
export function chatFade(dock: number, bottom: number) {
  const fade = Math.min(144, Math.max(48, dock - composerGap));
  return { height: bottom + composerGap + fade, fade };
}

/** 按最外两个图标中心定位，滑块两端各留 7dp，窄屏和分屏不超出可用宽度。 */
export function tabCapsuleInsets(width: number, centers: readonly number[]) {
  return { left: Math.max(0, centers[0] - 36), right: Math.max(0, width - centers[2] - 36) };
}

/** 两种列表 FAB 用同一尺寸和间距，列表末行也按这个轮廓让位。 */
export const listFabSize = 58;
export const listFabGap = 12;
export const listBottomPadding = (navHeight: number, hasFab: boolean) =>
  navHeight + (hasFab ? listFabSize + listFabGap + 4 : 20);

export const bottomTabIconSize = { mibo: 35, project: 23, 'cloud-assets': 22 } as const;

// MiBo-portrait 两种表情在 1024px 透明画布中的右边界（含描边）；其余两枚取 SVG 的几何边界。
export const miboTabRightEdge = {
  maid: 966, energy: 992, overtime: 988, builder: 941, teacher: 970, catgirl: 986,
} as const;
export function bottomTabPositions(width: number, originalPadding: number, originalGap: number, miboRight: number) {
  const old = (width - originalPadding * 2 + originalGap) / 3;
  const project = bottomTabIconSize.project * 11 / 24;
  const assets = bottomTabIconSize['cloud-assets'] * 10 / 24;
  const mibo = bottomTabIconSize.mibo * (miboRight / 1024 - 0.5);
  const left = old - Math.max(0, old - project - mibo) / 3;
  const right = old - Math.max(0, old - project - assets) / 3;
  return { centers: [width / 2 - left, width / 2, width / 2 + right],
    touchWidth: Math.min(72, Math.max(0, Math.min(left, right))) };
}
