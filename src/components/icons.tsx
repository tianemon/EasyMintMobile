import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { Animated, Easing, View } from 'react-native';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import type { PermissionMode } from '../protocol/types';
import type { ThemeColors } from '../theme/tokens';
import { useTheme } from '../theme/theme-context';

/**
 * 内联 SVG 图标库 —— path 数据抄自 PC 端手抄的 Lucide 路径（ChatBlocks 的工具图标表与
 * brain/spinner/折叠箭头/成功失败符、ChatPanel 的系统卡三图标、DelegationProgress 的委派五态、
 * PinLayer 的钉住图标），不引图标库，保证两端描边风格与尺寸一致。
 *
 * PC 用 `stroke="currentColor"` 继承文字色；RN 无此机制，改为每个图标由 color prop 传入
 * （默认值取该图标在 PC 上的语义**配色键名**，运行时按当前主题解析——不能写死颜色值，否则切主题不生效），
 * 尺寸统一走 iconSize 五档。
 * react-native-svg 会把 `<Svg>` 根上的 stroke/strokeWidth/linecap 继承给子元素
 * （原生 mergeProperties），因此子形状只写几何数据。
 */

/** 图标尺寸五档，取值与 PC 内联 SVG 的 width/height 一致 */
export const iconSize = {
  /** 10：工具卡成功 / 失败状态符 */
  status: 10,
  /** 11：后台浮层行的转圈 */
  pill: 11,
  /** 12：系统卡 kind 图标、工具执行中转圈、列表行标记 */
  card: 12,
  /** 13：工具图标、思考块标识、委派状态 */
  tool: 13,
  /** 14：列表行与导航箭头 */
  nav: 14,
} as const;

type GlyphProps = {
  size: number;
  color: string;
  viewBox?: string;
  strokeWidth?: number;
  strokeOpacity?: number;
  children: ReactNode;
};

/** 统一外壳：fill=none + stroke 描边风格（与 PC 的 svg 属性逐项对应） */
function Glyph({ size, color, viewBox = '0 0 24 24', strokeWidth = 2, strokeOpacity, children }: GlyphProps) {
  return <Svg width={size} height={size} viewBox={viewBox} fill="none" stroke={color} strokeWidth={strokeWidth}
    strokeOpacity={strokeOpacity} strokeLinecap="round" strokeLinejoin="round">{children}</Svg>;
}

// ── 模型图标（PC ModelGlyph.tsx + index.css 的 model-glyph-* 的 1:1 复刻）────────

/**
 * 三个节点：**只有 a 实心**，b / c 是空心描边。
 * 这是与 PC 最容易被漏掉的一处差异（曾把三个都画成实心）。
 */
const GLYPH_NODES = [
  { cx: 5, cy: 12, filled: true },
  { cx: 19, cy: 5.5, filled: false },
  { cx: 19, cy: 18.5, filled: false },
] as const;
/** 三条连线，d 取 PC 原文 */
const GLYPH_EDGES = ['M7.4 10.9 16.6 6.6', 'M7.4 13.1 16.6 17.4', 'M19 8.1v7.8'] as const;
const GLYPH_NODE_R = 2.6;
const GLYPH_STROKE = 2;
/** 聚拢动画的三角形中心与收缩比（PC 的位移量就是由这两个数推出来的） */
const GLYPH_CENTER = { x: 14.33, y: 12 };
const GLYPH_GATHER = 0.45;
/** 单程时长；往返一个循环 2.4s，对齐 PC 的 `2.4s ease-in-out infinite` */
const GLYPH_HALF_CYCLE_MS = 1200;
/** 视图盒边长（与 PC `<svg viewBox="0 0 24 24">` 一致；位移与缩放都写在这套用户坐标里） */
const GLYPH_VIEWBOX = 24;

/**
 * 模型图标（三点互联 + 连线）：输入卡的模型标签与状态行共用，与 PC 同一套几何。
 *
 * `animated` 只有状态行要（输入卡的标签保持静态，避免与状态行同时动）。
 *
 * 动效必须**在同一个 `<svg>` 里做几何变换**，与 PC 的 `.model-glyph-node-*` / `.model-glyph-edge`
 * （CSS transform 直接加在 `<circle>` / `<path>` 上，`transform-box: view-box`）逐项对应。
 * 曾踩过的坑：早先版本用 RN 的 Animated.View 包住各自一个 `<Svg>` 再缩放，缩放的是**已光栅化的图层**
 * —— 细描边（2 用户单位，14px 图标上约 1.2px）被降到 45% 时会被降采样吃掉，表现为线条随着聚拢消失；
 * 而圆点是实心、墨量够，所以看着没事。改成让 SVG 重绘矢量后，线的粗细与 PC 一致且不再发虚。
 *
 * 代价：SVG 的属性只能 JS 驱动（cx/cy/变换都不是 style 属性），没法走 useNativeDriver。
 * 换来的好处是位移与缩放共用同一个 Animated.Value——同一时钟，永远不会出现「点到了线没到」。
 */
export function ModelGlyph({ size = 15, color, animated = false }: { size?: number; color?: string; animated?: boolean }) {
  const { colors } = useTheme();
  const stroke = color ?? colors.textMuted;
  const svgProps = { viewBox: `0 0 ${GLYPH_VIEWBOX} ${GLYPH_VIEWBOX}`, fill: 'none', stroke, strokeWidth: GLYPH_STROKE, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

  if (animated) return <AnimatedModelGlyph size={size} stroke={stroke} svgProps={svgProps} />;
  return <Svg width={size} height={size} {...svgProps}>
    {GLYPH_NODES.map((node) => <Circle key={`${node.cx}-${node.cy}`} cx={node.cx} cy={node.cy} r={GLYPH_NODE_R}
      fill={node.filled ? stroke : 'none'} />)}
    {GLYPH_EDGES.map((d) => <Path key={d} d={d} />)}
  </Svg>;
}

type GlyphSvgProps = { viewBox: string; fill: string; stroke: string; strokeWidth: number; strokeLinecap: 'round'; strokeLinejoin: 'round' };

/**
 * 动效只能挂在 `<G>` 上：react-native-svg 给 G 重写了 setNativeProps，会把 x/y/scale/originX/originY
 * 折算成 matrix 再下发；挂在 Circle/Path 上时这些变换属性不会变成矩阵，动效会静默不生效。
 */
const AnimatedG = Animated.createAnimatedComponent(G);

function AnimatedModelGlyph({ size, stroke, svgProps }: { size: number; stroke: string; svgProps: GlyphSvgProps }) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(progress, { toValue: 1, duration: GLYPH_HALF_CYCLE_MS, easing: Easing.inOut(Easing.ease), useNativeDriver: false }),
      Animated.timing(progress, { toValue: 0, duration: GLYPH_HALF_CYCLE_MS, easing: Easing.inOut(Easing.ease), useNativeDriver: false }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [progress]);

  /** 点向三角形中心收拢（同 PC 的 translate 关键帧）：P′ = P + (C - P) × (1 - 收缩比) */
  const shiftTo = (from: number, to: number) => progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, (to - from) * (1 - GLYPH_GATHER)],
  });
  /** 连线层绕三角形中心收缩（等价于 PC 的 transform-origin: 14.33px 12px + scale） */
  const edgeScale = progress.interpolate({ inputRange: [0, 1], outputRange: [1, GLYPH_GATHER] });
  /**
   * 原点要**折进 x/y**，不能写在 originX/originY 上。
   * 原因：Animated 更新时只下发「带动效的属性」（`__getAnimatedValue()`），静态的 originX/originY 不在其中；
   * 库拿不到原点就会把缩放原点退化成 viewBox 原点(0,0)——现象是线往左上缩、位置偏移，而不是绕中心直线缩短。
   * 合成式：T((1-s)·C) ∘ S(s) 恰好等于「绕 C 缩放 s」（见 react-native-svg 的 appendTransform 合成顺序）。
   */
  const edgeShift = (center: number) => progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, center * (1 - GLYPH_GATHER)],
  });

  return <Svg width={size} height={size} {...svgProps}>
    {GLYPH_NODES.map((node) => <AnimatedG key={`${node.cx}-${node.cy}`}
      x={shiftTo(node.cx, GLYPH_CENTER.x)} y={shiftTo(node.cy, GLYPH_CENTER.y)}>
      <Circle cx={node.cx} cy={node.cy} r={GLYPH_NODE_R} fill={node.filled ? stroke : 'none'} />
    </AnimatedG>)}
    <AnimatedG scale={edgeScale} x={edgeShift(GLYPH_CENTER.x)} y={edgeShift(GLYPH_CENTER.y)}>
      {GLYPH_EDGES.map((d) => <Path key={d} d={d} />)}
    </AnimatedG>
  </Svg>;
}

// ── 形状数据（24 视图盒 / 16 视图盒，抄自 PC）────────────────

/** 大脑（Lucide brain）：思考块标识，与输入卡思考等级图标同源 */
const BRAIN: ReactNode = <>
  <Path d="M12 18V5" />
  <Path d="M15 13a4.17 4.17 0 0 1-3-4 4.17 4.17 0 0 1-3 4" />
  <Path d="M17.598 6.5A3 3 0 1 0 12 5a3 3 0 1 0-5.598 1.5" />
  <Path d="M17.997 5.125a4 4 0 0 1 2.526 5.77" />
  <Path d="M18 18a4 4 0 0 0 2-7.464" />
  <Path d="M19.967 17.483A4 4 0 1 1 12 18a4 4 0 1 1-7.967-.517" />
  <Path d="M6 18a4 4 0 0 1-2-7.464" />
  <Path d="M6.003 5.125a4 4 0 0 0-2.526 5.77" />
</>;

/** 机器人（Lucide bot）：委派 Agent / 系统卡 delegation / Agent 胶囊 */
const BOT: ReactNode = <>
  <Path d="M12 8V4H8" />
  <Rect width={16} height={12} x={4} y={8} rx={2} />
  <Path d="M2 14h2" />
  <Path d="M20 14h2" />
  <Path d="M15 13v2" />
  <Path d="M9 13v2" />
</>;

/** 终端（Lucide terminal-square）：bash/后台命令 / 系统卡 shell / Shell 胶囊 */
const TERMINAL: ReactNode = <>
  <Path d="m7 11 2-2-2-2" />
  <Path d="M11 13h4" />
  <Rect width={18} height={18} x={3} y={3} rx={2} ry={2} />
</>;

/** 圆圈感叹号（系统卡其余 kind） */
const ALERT: ReactNode = <>
  <Circle cx={8} cy={8} r={6.5} />
  <Path d="M8 7.5V11" />
  <Path d="M8 5h.01" />
</>;

/** 钉住（PC PinLayer 同一 path） */
const PIN: ReactNode = <>
  <Path d="M8 11.3V15" />
  <Path d="M6 7.2a1.33 1.33 0 0 1-.74 1.19l-1.19.6A1.33 1.33 0 0 0 3.33 10.16v.51a.67.67 0 0 0 .67.67h8a.67.67 0 0 0 .67-.67v-.51a1.33 1.33 0 0 0-.74-1.2l-1.19-.6a1.33 1.33 0 0 1-.74-1.2V4.67a.67.67 0 0 1 .67-.67 1.33 1.33 0 0 0 0-2.67H5.33a1.33 1.33 0 0 0 0 2.67.67.67 0 0 1 .67.67z" />
</>;

/** 已归档（PC 会话行的归档标记） */
const ARCHIVE: ReactNode = <>
  <Circle cx={8} cy={8} r={6} />
  <Path d="M8 4v5M8 8l2.5 2.5" />
</>;

/** 折叠箭头（PC 通用，10 视图盒）：收起指向右，展开 rotate-90 指向下 */
const CHEVRON = <Path d="M3.5 2l3 3-3 3" />;

type IconSpec = {
  defaultSize: number;
  /** 默认色取配色表的键名，由组件内按当前主题解析 */
  defaultColor: keyof ThemeColors;
  viewBox?: string;
  strokeWidth?: number;
  node: ReactNode;
};

/** 非工具类图标的默认尺寸/颜色 + 形状（默认值 = 该图标在 PC 上的语义场景） */
const ICONS = {
  brain: { defaultSize: iconSize.tool, defaultColor: 'toolTitle', node: BRAIN },
  check: { defaultSize: iconSize.status, defaultColor: 'success', strokeWidth: 2.5, node: <Path d="M20 6 9 17l-5-5" /> },
  cross: {
    defaultSize: iconSize.status, defaultColor: 'danger', strokeWidth: 2.5,
    node: <><Path d="M18 6 6 18" /><Path d="m6 6 12 12" /></>,
  },
  bot: { defaultSize: iconSize.tool, defaultColor: 'toolTitle', node: BOT },
  terminal: { defaultSize: iconSize.tool, defaultColor: 'toolTitle', node: TERMINAL },
  alert: { defaultSize: iconSize.card, defaultColor: 'toolTitle', viewBox: '0 0 16 16', strokeWidth: 1.6, node: ALERT },
  pin: { defaultSize: iconSize.card, defaultColor: 'textMuted', viewBox: '0 0 16 16', strokeWidth: 1.3, node: PIN },
  archive: { defaultSize: iconSize.card, defaultColor: 'textMuted', viewBox: '0 0 16 16', strokeWidth: 1.3, node: ARCHIVE },
} satisfies Record<string, IconSpec>;

export type IconName = keyof typeof ICONS | 'spinner';

/** 通用图标入口：`<Icon name="brain" size={iconSize.tool} color={colors.textMuted} />` */
export function Icon({ name, size, color }: { name: IconName; size?: number; color?: string }) {
  const { colors } = useTheme();
  if (name === 'spinner') return <SpinIcon size={size} color={color} />;
  const spec: IconSpec = ICONS[name];
  return <Glyph size={size ?? spec.defaultSize} color={color ?? colors[spec.defaultColor]} viewBox={spec.viewBox} strokeWidth={spec.strokeWidth}>{spec.node}</Glyph>;
}

/** 转圈（PC animate-spin 的 RN 版：外层 Animated 旋转） */
export function SpinIcon({ size = iconSize.card, color }: { size?: number; color?: string }) {
  const { colors } = useTheme();
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(spin, {
      toValue: 1,
      duration: 900,
      easing: Easing.linear,
      useNativeDriver: true,
    }));
    loop.start();
    return () => loop.stop();
  }, [spin]);
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  return <Animated.View style={{ width: size, height: size, transform: [{ rotate }] }}>
    <Glyph size={size} color={color ?? colors.accent} viewBox="0 0 16 16">
      <Circle cx={8} cy={8} r={6} opacity={0.25} />
      <Path d="M14 8a6 6 0 00-6-6" strokeLinecap="round" />
    </Glyph>
  </Animated.View>;
}

/** 折叠箭头：收起（右）/ 展开（下）/ 返回（左） */
export function ChevronIcon({ size = iconSize.status, color, direction = 'right' }: {
  size?: number;
  color?: string;
  direction?: 'right' | 'down' | 'left';
}) {
  const { colors } = useTheme();
  const rotate = direction === 'left' ? '180deg' : direction === 'down' ? '90deg' : '0deg';
  return <View style={{ width: size, height: size, transform: [{ rotate }] }}>
    <Glyph size={size} color={color ?? colors.textMuted} viewBox="0 0 10 10" strokeWidth={1.6}>{CHEVRON}</Glyph>
  </View>;
}

/** 系统卡头部 kind 图标：委派=bot / 后台命令=终端 / 其余=圆圈感叹号 */
export function SystemKindIcon({ kind, size = iconSize.card, color }: { kind: string; size?: number; color?: string }) {
  const { colors } = useTheme();
  const resolved = color ?? colors.toolTitle;
  if (kind === 'delegation') return <Icon name="bot" size={size} color={resolved} />;
  if (kind === 'shell') return <Icon name="terminal" size={size} color={resolved} />;
  return <Icon name="alert" size={size} color={resolved} />;
}

export type DelegateStatus = 'pending' | 'running' | 'completed' | 'failed' | 'aborted';

/**
 * 委派状态五态：运行中=转圈(accent) / 完成=圆勾(success) / 失败=圆叉(danger) /
 * 中止=圆内双竖线(textSecondary，主动停止 ≠ 执行报错) / 待运行=空心圆(60% 灰，区别于中止)
 */
export function DelegateStatusIcon({ status, size = iconSize.tool }: { status?: DelegateStatus; size?: number }) {
  const { colors } = useTheme();
  if (status === 'running') return <SpinIcon size={size} />;
  if (status === 'completed') {
    return <Glyph size={size} color={colors.success} viewBox="0 0 16 16" strokeWidth={1.6}>
      <Circle cx={8} cy={8} r={6.5} /><Path d="M5 8l2 2 4-4" />
    </Glyph>;
  }
  if (status === 'failed') {
    return <Glyph size={size} color={colors.danger} viewBox="0 0 16 16" strokeWidth={1.6}>
      <Circle cx={8} cy={8} r={6.5} /><Path d="M6 6l4 4M10 6l-4 4" />
    </Glyph>;
  }
  if (status === 'aborted') {
    return <Glyph size={size} color={colors.textSecondary} viewBox="0 0 16 16" strokeWidth={1.6}>
      <Circle cx={8} cy={8} r={6.5} /><Path d="M6.5 6v4M9.5 6v4" />
    </Glyph>;
  }
  return <Glyph size={size} color={colors.textSecondary} strokeOpacity={0.6} viewBox="0 0 16 16" strokeWidth={1.6}>
    <Circle cx={8} cy={8} r={6.5} />
  </Glyph>;
}

// ── 工具图标 ─────────────────────────────────────────

/** 工具图标形状：按 name 归类取 Lucide path（映射与 PC `toolIconPaths` 逐条对应） */
function toolIconShape(name: string): ReactNode | null {
  let n = name.toLowerCase();
  if (n.startsWith('mcp__') || n === 'search_mcp_tools' || n === 'call_mcp_tool') n = 'mcp'; // MCP 工具统一扳手
  switch (n) {
    // 定时任务（clock）：1.8.0 新增，PC toolIconPaths 同款
    case 'create_scheduled_task': case 'update_scheduled_task': case 'read_scheduled_tasks':
      return <><Circle cx={12} cy={12} r={9} /><Path d="M12 7v5l3 2" /></>;
    case 'bash': case 'powershell': return <><Path d="m7 11 2-2-2-2" /><Path d="M11 13h4" /><Rect width={18} height={18} x={3} y={3} rx={2} ry={2} /></>;
    case 'edit': return <><Path d="M12.659 22H18a2 2 0 0 0 2-2V8a2.4 2.4 0 0 0-.706-1.706l-3.588-3.588A2.4 2.4 0 0 0 14 2H6a2 2 0 0 0-2 2v9.34" /><Path d="M14 2v5a1 1 0 0 0 1 1h5" /><Path d="M10.378 12.622a1 1 0 0 1 3 3.003L8.36 20.637a2 2 0 0 1-.854.506l-2.867.837a.5.5 0 0 1-.62-.62l.836-2.869a2 2 0 0 1 .506-.853z" /></>;
    case 'read': return <><Path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" /><Circle cx={12} cy={12} r={3} /></>;
    case 'generate_image': return <><Rect x={3} y={3} width={18} height={18} rx={2} /><Circle cx={8} cy={8} r={1} /><Path d="m21 15-5-5L5 21" /></>;
    case 'write': return <><Path d="M13 21h8" /><Path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" /></>;
    // 搜索文件（file-search-corner）
    case 'grep': return <><Path d="M11.1 22H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.706.706l3.589 3.588A2.4 2.4 0 0 1 20 8v3.25" /><Path d="M14 2v5a1 1 0 0 0 1 1h5" /><Path d="m21 22-2.88-2.88" /><Circle cx={16} cy={17} r={3} /></>;
    // 目录类：find 展开态 / ls 收起态（PC 与 FileTreePanel 同源）
    case 'find': return <Path d="m6 14 1.5-2.9A2 2 0 019.24 10H20a2 2 0 011.94 2.5l-1.54 6a2 2 0 01-1.95 1.5H4a2 2 0 01-2-2V7c0-1.1.9-2 2-2h2" />;
    case 'ls': return <Path d="M20 20a2 2 0 002-2V8a2 2 0 00-2-2h-7.9a2 2 0 01-1.69-.9L9.6 3.9A2 2 0 007.93 3H4a2 2 0 00-2 2v13a2 2 0 002 2z" />;
    // agent 类（bot）
    case 'task': case 'create_agent_template': case 'list_agents': case 'read_agent_log': case 'stop_agent': return BOT;
    // 知识 / 技能（wrench）
    case 'memory': case 'experience': case 'use_skill': case 'manage_skill': case 'learn': case 'search_experiences':
    case 'import_skill': case 'import_mcp_server':
      return <Path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z" />;
    // MCP 工具调用（plug）
    case 'mcp': return <><Path d="M12 22v-5" /><Path d="M15 8V2" /><Path d="M17 8a1 1 0 0 1 1 1v4a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1z" /><Path d="M9 8V2" /></>;
    // 项目类（folder-kanban）
    case 'show_confirm_dev': case 'refresh_tasks': case 'set_task_status': case 'show_prototype':
      return <><Path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z" /><Path d="M8 10v4" /><Path d="M12 10v2" /><Path d="M16 10v6" /></>;
    // issue（bug）
    case 'list_issues': case 'set_issue_status':
      return <><Path d="M12 20v-9" /><Path d="M14 7a4 4 0 0 1 4 4v3a6 6 0 0 1-12 0v-3a4 4 0 0 1 4-4z" /><Path d="M14.12 3.88 16 2" /><Path d="M21 21a4 4 0 0 0-3.81-4" /><Path d="M21 5a4 4 0 0 1-3.55 3.97" /><Path d="M22 13h-4" /><Path d="M3 21a4 4 0 0 1 3.81-4" /><Path d="M3 5a4 4 0 0 0 3.55 3.97" /><Path d="M6 13H2" /><Path d="m8 2 1.88 1.88" /><Path d="M9 7.13V6a3 3 0 1 1 6 0v1.13" /></>;
    // 联网搜索（world-search：地球 + 放大镜）
    case 'web_search':
      return <><Path d="M21 12a9 9 0 1 0 -9 9" /><Path d="M3.6 9h16.8" /><Path d="M3.6 15h7.9" /><Path d="M11.5 3a17 17 0 0 0 0 18" /><Path d="M12.5 3a16.984 16.984 0 0 1 2.574 8.62" /><Path d="M15 18a3 3 0 1 0 6 0a3 3 0 1 0 -6 0" /><Path d="M20.2 20.2l1.8 1.8" /></>;
    // 抓取网页（world-download：地球 + 下箭头）——与搜索同族但动作必须能区分
    case 'web_fetch':
      return <><Path d="M21 12a9 9 0 1 0 -9 9" /><Path d="M3.6 9h16.8" /><Path d="M3.6 15h8.4" /><Path d="M11.578 3a17 17 0 0 0 0 18" /><Path d="M12.5 3c1.719 2.755 2.5 5.876 2.5 9" /><Path d="M18 14v7m-3 -3l3 3l3 -3" /></>;
    // 待办（list-clock）
    case 'todo_write': case 'todo_user':
      return <><Path d="M16 13v2.2l1.6 1" /><Path d="M3 12h3.458" /><Path d="M3 19h3.832" /><Path d="M3 5h18" /><Circle cx={16} cy={15} r={6} /></>;
    // 提问（message-circle-question-mark）
    case 'ask_user': case 'offer_domain_guidance':
      return <><Path d="M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719" /><Path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" /><Path d="M12 17h.01" /></>;
    // 图片（photo-ai）
    case 'describe_image':
      return <><Path d="M15 8h.01" /><Path d="M10 21h-4a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v5" /><Path d="M3 16l5-5c.928-.893 2.072-.893 3 0l1 1" /><Path d="M14 21v-4a2 2 0 1 1 4 0v4" /><Path d="M14 19h4" /><Path d="M21 15v6" /></>;
    default: return null;
  }
}

/** 工具标题图标（按工具名归类，未知工具不渲染——与 PC 一致） */
export function ToolIcon({ name, size = iconSize.tool, color }: { name: string; size?: number; color?: string }) {
  const { colors } = useTheme();
  const shape = toolIconShape(name);
  if (!shape) return null;
  return <Glyph size={size} color={color ?? colors.toolTitle}>{shape}</Glyph>;
}

// ── 输入卡与其它自有图标 ──────────────────────────────

/** 输入卡工具栏图标：模型 / 权限 / 思考等级 */
export function ComposerIcon({ kind, permission, active = false }: { kind: 'model' | 'permission' | 'thinking'; permission?: PermissionMode; active?: boolean }) {
  const { colors } = useTheme();
  const color = kind === 'permission' && permission === 'full' ? colors.permissionOn : active ? colors.textPrimary : colors.textMuted;
  if (kind === 'model') return <ModelGlyph size={15} color={color} />;
  if (kind === 'permission') return <Svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
    {permission === 'full' ? <><Path d="M12 8v4" /><Path d="M12 16h.01" /></> : permission === 'readonly' ? <><Rect x={9} y={11} width={6} height={5} rx={1} /><Path d="M10.5 11V9.5a1.5 1.5 0 0 1 3 0V11" /></> : <Path d="m9 12 2 2 4-4" />}
  </Svg>;
  return <Glyph size={15} color={color}>{BRAIN}</Glyph>;
}

/**
 * 附件类型图标：图片 / 文档。path 与描边参数抄自 PC `ChatInput.tsx` 附件菜单里的两个内联 svg
 * （`width/height=15`、`viewBox="0 0 16 16"`、`strokeWidth=1.4`）——比工具栏图标的 stroke 2 细一档，照抄不归一。
 */
export function AttachmentKindIcon({ kind, size = 15, color }: { kind: 'image' | 'doc'; size?: number; color?: string }) {
  const { colors } = useTheme();
  return <Glyph size={size} color={color ?? colors.textSecondary} viewBox="0 0 16 16" strokeWidth={1.4}>
    {kind === 'image'
      ? <><Rect x={1.5} y={2.5} width={13} height={11} rx={2} /><Circle cx={5} cy={6} r={1.2} /><Path d="M1.5 11l3.5-3.5 2.5 2.5 3-4 4 5" /></>
      : <><Path d="M3 2h7l4 4v9a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z" /><Path d="M10 2v4h4M6 9h4M6 12h4" /></>}
  </Glyph>;
}

/** 发送键图标（停止态是红方块） */
export function SendIcon({ stop }: { stop: boolean }) {
  const { colors } = useTheme();
  return <Svg width={stop ? 16 : 14} height={stop ? 16 : 14} viewBox="0 0 16 16" fill="currentColor" color={stop ? colors.danger : colors.textInverse}>
    {stop ? <Rect x={3} y={3} width={10} height={10} rx={1} fill={colors.danger} /> : <Path d="M1 1l14 7-14 7 4-7-4-7z" fill={colors.textInverse} />}
  </Svg>;
}

/** 新建会话悬浮按钮图标（圆角气泡 + 加号，与桌面 SessionBar 同源） */
export function NewChatIcon({ color }: { color?: string } = {}) {
  const { colors } = useTheme();
  return <Svg width={24} height={24} viewBox="0 0 24 24" fill="none"><Path d="M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719" stroke={color ?? colors.textInverse} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" /><Path d="M8 12h8M12 8v8" stroke={color ?? colors.textInverse} strokeWidth={1.8} strokeLinecap="round" /></Svg>;
}

// ── 界面级图标：设置齿轮 / 外观三档 ────────────────────────────
// 形状取自桌面端同款（齿轮是 Lucide settings，外观三档对 EasyEdit 的
// `_ThemeSlider`）：描边风格与其它图标一致，尺寸由调用方给。

const GEAR: ReactNode = <>
  <Circle cx="12" cy="12" r="3.1" />
  <Path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.9 19.3a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.7 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.7 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.7a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15 4.7a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.3 9v.01a1.7 1.7 0 0 0 1.56 1.02H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1.02z" />
</>;
const SUN: ReactNode = <>
  <Circle cx="12" cy="12" r="4.2" />
  <Path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.4 5.4 7 7M17 17l1.6 1.6M18.6 5.4 17 7M7 17l-1.6 1.6" />
</>;
const MOON: ReactNode = <Path d="M20.5 14.6A8.6 8.6 0 0 1 9.4 3.5a8.7 8.7 0 1 0 11.1 11.1z" />;

/** 设置齿轮（一级首页右上角） */
export function GearIcon({ size = 18, color, strokeWidth = 1.6 }: { size?: number; color?: string; strokeWidth?: number }) {
  const { colors } = useTheme();
  return <Glyph size={size} color={color ?? colors.textMuted} strokeWidth={strokeWidth}>{GEAR}</Glyph>;
}

/** 外观三档：浅色 / 深色 / 自动（半圆填充是「自动」的标准写法） */
export function AppearanceIcon({ mode, size = 17, color }: { mode: 'light' | 'dark' | 'auto'; size?: number; color?: string }) {
  const { colors } = useTheme();
  const stroke = color ?? colors.textMuted;
  if (mode === 'light') return <Glyph size={size} color={stroke} strokeWidth={1.7}>{SUN}</Glyph>;
  if (mode === 'dark') return <Glyph size={size} color={stroke} strokeWidth={1.7}>{MOON}</Glyph>;
  return <Glyph size={size} color={stroke} strokeWidth={1.7}>
    <Circle cx="12" cy="12" r="8.6" />
    <Path d="M12 3.4a8.6 8.6 0 0 0 0 17.2z" fill={stroke} stroke="none" />
  </Glyph>;
}

/** 与桌面 Mint 的录音停止图标共用相同的几何比例。 */
export function DictationStopIcon({ size = 18, color }: { size?: number; color: string }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" color={color}>
    <Rect x={5} y={5} width={14} height={14} rx={2.5} fill="currentColor" />
  </Svg>;
}

/** 语音输入（麦克风）；录音中由调用方换成停止键 */
export function MicIcon({ size = 18, color }: { size?: number; color?: string }) {
  const { colors } = useTheme();
  return <Glyph size={size} color={color ?? colors.textMuted} strokeWidth={1.7}>
    <Path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z" />
    <Path d="M19 11a7 7 0 0 1-14 0M12 18v3" />
  </Glyph>;
}

/** 任务图标：与桌面 MiBo 的 list-bot 路径及线宽一致。 */
export function TasksIcon({ size = 18, color }: { size?: number; color?: string }) {
  const { colors } = useTheme();
  return <Glyph size={size} color={color ?? colors.textSecondary} strokeWidth={2}>
    <Path d="M3 5h18" /><Path d="M3 12h5" /><Path d="M3 19h5" />
    <G strokeWidth={1.5}>
      <Path d="M16.5 12V8.5H14" /><Rect x={12} y={12} width={9} height={7.5} rx={1.5} />
      <Path d="M10.5 15.75H12" /><Path d="M21 15.75h1.5" />
      <Path d="M15 15v1.5" /><Path d="M18 15v1.5" />
    </G>
  </Glyph>;
}

export function MiBoTodosIcon({ size = 20, color }: { size?: number; color?: string }) {
  const { colors } = useTheme();
  return <Glyph size={size} color={color ?? colors.textSecondary} strokeWidth={2}>
    <Path d="m3 6 2 2 4-4M13 6h8M3 12h6M13 12h8M3 18h6M13 18h8" />
  </Glyph>;
}

/** 复制（桌面端 ChatBubbleActions 的 CopyBubbleBtn：16×16 两个矩形一前一后） */
export function CopyIcon({ size = 13, color }: { size?: number; color?: string }) {
  const { colors } = useTheme();
  return <Svg width={size} height={size} viewBox="0 0 16 16" fill="none"
    stroke={color ?? colors.textSecondary} strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round">
    <Rect x={5.5} y={5.5} width={8} height={8} rx={1.5} />
    <Path d="M10.5 5.5v-2a1 1 0 00-1-1h-6a1 1 0 00-1 1v6a1 1 0 001 1h2" />
  </Svg>;
}

/** 已复制（同款按钮的成功态） */
export function CheckIcon({ size = 13, color }: { size?: number; color?: string }) {
  const { colors } = useTheme();
  return <Svg width={size} height={size} viewBox="0 0 16 16" fill="none"
    stroke={color ?? colors.success} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M3 8.5l3.5 3.5L13 5.5" />
  </Svg>;
}

/** 加号（设备页的「添加设备」悬浮按钮；与 NewChatIcon 分开：这里不需要气泡底） */
export function PlusIcon({ size = 22, color }: { size?: number; color?: string }) {
  const { colors } = useTheme();
  return <Glyph size={size} color={color ?? colors.textInverse} strokeWidth={2}>{<Path d="M12 5v14M5 12h14" />}</Glyph>;
}
