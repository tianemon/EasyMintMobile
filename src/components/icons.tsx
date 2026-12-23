import { useEffect, useRef } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { Animated, Easing } from 'react-native';
import {
  Bot, Brain, Bug, Check, ChevronDown, ChevronLeft, ChevronRight, Circle as CircleIcon,
  CircleCheck, CirclePause, CircleX, Clock, Compass, Contrast, Copy, Eye, FilePen, FileSearchCorner,
  FileText, Folder, FolderKanban, FolderOpen, Image as ImageIcon, Info, ListClock, ListTodo,
  LoaderCircle, MessageCirclePlus, MessageCircleQuestionMark, Mic, Moon, PenLine, Pin, Plug,
  Plus, Settings, ShieldAlert, ShieldCheck, ShieldLock, Square, SquareTerminal,
  Sun, Wrench, X, type LucideIcon,
} from 'lucide-react-native';
import Share2, { __iconData as shareData } from 'lucide-react-native/icons/share-2';
import Svg, { Circle, G, Line, Path, Rect } from 'react-native-svg';
import type { PermissionMode } from '../protocol/types';
import type { ThemeColors } from '../theme/tokens';
import { useTheme } from '../theme/theme-context';

/** 图标尺寸五档，与桌面端保持一致 */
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

type GlyphProps = { size: number; color: string };

/** 仅供非 Lucide 图标使用。 */
function Glyph({ size, color, strokeWidth = 2, children }: GlyphProps & { strokeWidth?: number; children: ReactNode }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth}
    strokeLinecap="round" strokeLinejoin="round">{children}</Svg>;
}

/** 云端资产：使用确认过的四圆网格造型。 */
export function CloudAssetsIcon({ size, color }: GlyphProps) {
  return <Glyph size={size} color={color}>
    <Circle cx={17.5} cy={17.5} r={3.5} />
    <Circle cx={17.5} cy={6.5} r={3.5} />
    <Circle cx={6.5} cy={17.5} r={3.5} />
    <Circle cx={6.5} cy={6.5} r={3.5} />
  </Glyph>;
}

/** 项目入口：与用户确认的 Folder Message Circle 造型一致。 */
export function ProjectTabIcon({ size, color }: GlyphProps) {
  return <Glyph size={size} color={color}>
    <Path d="M10.3 20H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.98a2 2 0 0 1 1.69.9l.66 1.2A2 2 0 0 0 12 6h8a2 2 0 0 1 2 2v3.3" />
    <Path d="M21.4 19.2Q21.2 19.5 21.4 20L22 22L20 21.4Q19.5 21.2 19.2 21.4A4.5 4.5 0 1 1 21.4 19.2Z" />
  </Glyph>;
}

// 静态和动画都使用同一份 Lucide Share2。动画需在单个 Svg 内分组移动，
// 缩放外层 View 会让已光栅化的细线消失。与桌面端一致，只填充最左侧节点。
const GLYPH_NODES = shareData.node.filter(([tag]) => tag === 'circle')
  .map(([, { cx, cy, r }]) => ({ cx: Number(cx), cy: Number(cy), r: Number(r) }));
const GLYPH_EDGES = shareData.node.filter(([tag]) => tag === 'line')
  .map(([, { x1, x2, y1, y2 }]) => ({ x1, x2, y1, y2 }));
const GLYPH_LEFT = GLYPH_NODES.find(node => node.cx < 12);
const GLYPH_CENTER = { x: 14, y: 12 };
const GLYPH_GATHER = 0.45;
const GLYPH_HALF_CYCLE_MS = 1200;

export function ModelGlyph({ size = 15, color, animated = false }: { size?: number; color?: string; animated?: boolean }) {
  const { colors } = useTheme();
  const stroke = color ?? colors.textMuted;
  if (animated) return <AnimatedModelGlyph size={size} color={stroke} />;
  return <Share2 size={size} color={stroke}>
    {GLYPH_LEFT && <Circle {...GLYPH_LEFT} fill={stroke} stroke="none" />}
  </Share2>;
}

/**
 * 动效只能挂在 `<G>` 上：react-native-svg 给 G 重写了 setNativeProps，会把 x/y/scale/originX/originY
 * 折算成 matrix 再下发；挂在 Circle/Path 上时这些变换属性不会变成矩阵，动效会静默不生效。
 */
const AnimatedG = Animated.createAnimatedComponent(G);

function AnimatedModelGlyph({ size, color }: GlyphProps) {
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
  /** 连线层绕三角形中心收缩（等价于 PC 的 transform-origin: 14px 12px + scale） */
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

  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2}
    strokeLinecap="round" strokeLinejoin="round">
    {GLYPH_NODES.map((node) => <AnimatedG key={`${node.cx}-${node.cy}`}
      x={shiftTo(node.cx, GLYPH_CENTER.x)} y={shiftTo(node.cy, GLYPH_CENTER.y)}>
      <Circle {...node} fill={node === GLYPH_LEFT ? color : 'none'} />
    </AnimatedG>)}
    <AnimatedG scale={edgeScale} x={edgeShift(GLYPH_CENTER.x)} y={edgeShift(GLYPH_CENTER.y)}>
      {GLYPH_EDGES.map((edge) => <Line key={edge.y1} {...edge} />)}
    </AnimatedG>
  </Svg>;
}

type IconSpec = {
  defaultSize: number;
  defaultColor: keyof ThemeColors;
  strokeWidth?: number;
  component: LucideIcon;
};

/** 颜色在渲染时按主题解析；原 16×16 图标的线宽按 24×24 等比换算。 */
const ICONS = {
  brain: { defaultSize: iconSize.tool, defaultColor: 'toolTitle', component: Brain },
  check: { defaultSize: iconSize.status, defaultColor: 'success', strokeWidth: 2.5, component: Check },
  cross: { defaultSize: iconSize.status, defaultColor: 'danger', strokeWidth: 2.5, component: X },
  bot: { defaultSize: iconSize.tool, defaultColor: 'toolTitle', component: Bot },
  terminal: { defaultSize: iconSize.tool, defaultColor: 'toolTitle', component: SquareTerminal },
  alert: { defaultSize: iconSize.card, defaultColor: 'toolTitle', strokeWidth: 2.4, component: Info },
  pin: { defaultSize: iconSize.card, defaultColor: 'textMuted', strokeWidth: 1.95, component: Pin },
  archive: { defaultSize: iconSize.card, defaultColor: 'textMuted', strokeWidth: 1.95, component: Clock },
} satisfies Record<string, IconSpec>;

export type IconName = keyof typeof ICONS | 'spinner';

/** 通用图标入口：`<Icon name="brain" size={iconSize.tool} color={colors.textMuted} />` */
export function Icon({ name, size, color }: { name: IconName; size?: number; color?: string }) {
  const { colors } = useTheme();
  if (name === 'spinner') return <SpinIcon size={size} color={color} />;
  const { component: GlyphIcon, defaultSize, defaultColor, strokeWidth }: IconSpec = ICONS[name];
  return <GlyphIcon size={size ?? defaultSize} color={color ?? colors[defaultColor]} strokeWidth={strokeWidth} />;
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
      isInteraction: false,
    }));
    loop.start();
    return () => loop.stop();
  }, [spin]);
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  return <Animated.View style={{ width: size, height: size, transform: [{ rotate }] }}>
    <LoaderCircle size={size} color={color ?? colors.accent} strokeWidth={3} />
  </Animated.View>;
}

/** 折叠箭头：收起（右）/ 展开（下）/ 返回（左） */
export function ChevronIcon({ size = iconSize.status, color, direction = 'right', strokeWidth = 2.5 }: {
  strokeWidth?: number;
  size?: number;
  color?: string;
  direction?: 'right' | 'down' | 'left';
}) {
  const { colors } = useTheme();
  const Chevron = direction === 'left' ? ChevronLeft : direction === 'down' ? ChevronDown : ChevronRight;
  return <Chevron size={size} color={color ?? colors.textMuted} strokeWidth={strokeWidth} />;
}

/** 系统卡头部 kind 图标：委派=bot / 后台命令=终端 / 其余=圆圈信息 */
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
  const props = { size, strokeWidth: 2.4 };
  if (status === 'completed') return <CircleCheck {...props} color={colors.success} />;
  if (status === 'failed') return <CircleX {...props} color={colors.danger} />;
  if (status === 'aborted') return <CirclePause {...props} color={colors.textSecondary} />;
  return <CircleIcon {...props} color={colors.textSecondary} strokeOpacity={0.6} />;
}

// ── 工具图标 ─────────────────────────────────────────

// Tabler: world-search、world-download、photo-ai，保留两端共用的原图形。
function WorldSearch(props: GlyphProps) {
  return <Glyph {...props}>
    <Path d="M21 12a9 9 0 1 0 -9 9" />
    <Path d="M3.6 9h16.8" />
    <Path d="M3.6 15h7.9" />
    <Path d="M11.5 3a17 17 0 0 0 0 18" />
    <Path d="M12.5 3a16.984 16.984 0 0 1 2.574 8.62" />
    <Path d="M15 18a3 3 0 1 0 6 0a3 3 0 1 0 -6 0" />
    <Path d="M20.2 20.2l1.8 1.8" />
  </Glyph>;
}

function WorldDownload(props: GlyphProps) {
  return <Glyph {...props}>
    <Path d="M21 12a9 9 0 1 0 -9 9" />
    <Path d="M3.6 9h16.8" />
    <Path d="M3.6 15h8.4" />
    <Path d="M11.578 3a17 17 0 0 0 0 18" />
    <Path d="M12.5 3c1.719 2.755 2.5 5.876 2.5 9" />
    <Path d="M18 14v7m-3 -3l3 3l3 -3" />
  </Glyph>;
}

function PhotoAi(props: GlyphProps) {
  return <Glyph {...props}>
    <Path d="M15 8h.01" />
    <Path d="M10 21h-4a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v5" />
    <Path d="M3 16l5-5c.928-.893 2.072-.893 3 0l1 1" />
    <Path d="M14 21v-4a2 2 0 1 1 4 0v4" />
    <Path d="M14 19h4" />
    <Path d="M21 15v6" />
  </Glyph>;
}

function toolIconShape(name: string): ComponentType<GlyphProps> | null {
  let n = name.toLowerCase();
  if (n.startsWith('mcp__') || n === 'search_mcp_tools' || n === 'call_mcp_tool') n = 'mcp'; // MCP 工具统一插头
  switch (n) {
    // 定时任务（clock）：1.8.0 新增，与 PC 同款
    case 'create_scheduled_task': case 'update_scheduled_task': case 'read_scheduled_tasks':
      return Clock;
    case 'bash': case 'powershell': return SquareTerminal;
    case 'edit': return FilePen;
    case 'read': return Eye;
    case 'list_image_models': return ImageIcon;
    case 'write': return PenLine;
    // 搜索文件（file-search-corner）
    case 'grep': return FileSearchCorner;
    // 目录类：find 展开态 / ls 收起态（PC 与 FileTreePanel 同源）
    case 'find': return FolderOpen;
    case 'ls': return Folder;
    // agent 类（bot）
    case 'subagent': case 'task': case 'create_agent_template': case 'list_agents': case 'read_agent_log': case 'stop_agent': return Bot;
    // 知识 / 技能（wrench）
    case 'memory': case 'experience': case 'use_skill': case 'manage_skill': case 'learn': case 'search_experiences':
    case 'import_skill': case 'import_mcp_server':
      return Wrench;
    // MCP 工具调用（plug）
    case 'mcp': return Plug;
    // 项目类（folder-kanban）
    case 'show_confirm_dev': case 'refresh_tasks': case 'set_task_status': case 'show_prototype':
      return FolderKanban;
    // issue（bug）
    case 'list_issues': case 'set_issue_status':
      return Bug;
    case 'browser': return Compass;
    // 联网搜索（world-search：地球 + 放大镜）
    case 'web_search':
      return WorldSearch;
    // 抓取网页（world-download：地球 + 下箭头）——与搜索同族但动作必须能区分
    case 'web_fetch':
      return WorldDownload;
    // 待办（list-clock）
    case 'todo_write': case 'todo_user':
      return ListClock;
    // 提问（message-circle-question-mark）
    case 'ask_user': case 'offer_domain_guidance':
      return MessageCircleQuestionMark;
    // 图片（photo-ai）
    case 'generate_image': case 'describe_image': case 'inline_image':
      return PhotoAi;
    default: return null;
  }
}

/** 工具标题图标（按工具名归类，未知工具不渲染——与 PC 一致） */
export function ToolIcon({ name, size = iconSize.tool, color }: { name: string; size?: number; color?: string }) {
  const { colors } = useTheme();
  const Tool = toolIconShape(name);
  return Tool ? <Tool size={size} color={color ?? colors.toolTitle} /> : null;
}

/** 输入卡工具栏图标：模型 / 权限 / 思考等级 */
export function ComposerIcon({ kind, permission, active = false }: { kind: 'model' | 'permission' | 'thinking'; permission?: PermissionMode; active?: boolean }) {
  const { colors } = useTheme();
  const color = kind === 'permission' && permission === 'full' ? colors.permissionOn : active ? colors.textPrimary : colors.textMuted;
  if (kind === 'model') return <ModelGlyph size={15} color={color} />;
  if (kind === 'permission') {
    const Shield = permission === 'full' ? ShieldAlert : permission === 'readonly' ? ShieldLock : ShieldCheck;
    return <Shield size={15} color={color} />;
  }
  return <Brain size={15} color={color} />;
}

export function AttachmentKindIcon({ kind, size = 15, color }: { kind: 'image' | 'doc'; size?: number; color?: string }) {
  const { colors } = useTheme();
  const Attachment = kind === 'image' ? ImageIcon : FileText;
  return <Attachment size={size} color={color ?? colors.textSecondary} strokeWidth={2.1} />;
}

export function SendIcon({ stop }: { stop: boolean }) {
  const { colors } = useTheme();
  if (stop) return <Square size={16} viewBox="-2 -2 28 28" color={colors.danger} fill={colors.danger} strokeWidth={0} />;
  return <Svg width={14} height={14} viewBox="0 0 16 16" color={colors.textInverse}><Path d="M1 1l14 7-14 7 4-7-4-7z" fill={colors.textInverse} /></Svg>;
}

export function NewChatIcon({ color }: { color?: string } = {}) {
  const { colors } = useTheme();
  return <MessageCirclePlus size={24} color={color ?? colors.textInverse} strokeWidth={1.8} />;
}

export function GearIcon({ size = 18, color, strokeWidth = 1.6 }: { size?: number; color?: string; strokeWidth?: number }) {
  const { colors } = useTheme();
  return <Settings size={size} color={color ?? colors.textMuted} strokeWidth={strokeWidth} />;
}

export function AppearanceIcon({ mode, size = 17, color }: { mode: 'light' | 'dark' | 'auto'; size?: number; color?: string }) {
  const { colors } = useTheme();
  const Appearance = mode === 'light' ? Sun : mode === 'dark' ? Moon : Contrast;
  return <Appearance size={size} color={color ?? colors.textMuted} strokeWidth={1.7} />;
}

/** 与桌面 Mint 的录音停止图标共用相同的几何比例。 */
export function DictationStopIcon({ size = 18, color }: { size?: number; color: string }) {
  return <Square size={size} viewBox="-3.5 -3.5 31 31" color={color} fill={color} strokeWidth={0} />;
}

export function MicIcon({ size = 18, color }: { size?: number; color?: string }) {
  const { colors } = useTheme();
  return <Mic size={size} color={color ?? colors.textMuted} strokeWidth={1.7} />;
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
  return <ListTodo size={size} color={color ?? colors.textSecondary} />;
}

export function CopyIcon({ size = 13, color }: { size?: number; color?: string }) {
  const { colors } = useTheme();
  return <Copy size={size} color={color ?? colors.textSecondary} strokeWidth={2.1} />;
}

export function CheckIcon({ size = 13, color }: { size?: number; color?: string }) {
  const { colors } = useTheme();
  return <Check size={size} color={color ?? colors.success} strokeWidth={2.55} />;
}

export function PlusIcon({ size = 22, color }: { size?: number; color?: string }) {
  const { colors } = useTheme();
  return <Plus size={size} color={color ?? colors.textInverse} />;
}
