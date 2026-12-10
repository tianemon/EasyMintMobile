/**
 * 底部切换栏的内容高度（不含安全区：SafeAreaView 已经留过）。
 *
 * 栏本身是绝对定位、盖在页面内容上的——这样列表能滚到它下面，玻璃才有东西可模糊。
 * 因此各页的底部浮层与列表内边距要让开这段高度。
 */
export const tabBarHeight = 49;

/** 两种列表 FAB 用同一尺寸和间距，列表末行也按这个轮廓让位。 */
export const listFabSize = 58;
export const listFabGap = 12;
export const listBottomPadding = (navHeight: number, hasFab: boolean) =>
  navHeight + (hasFab ? listFabSize + listFabGap + 4 : 20);
