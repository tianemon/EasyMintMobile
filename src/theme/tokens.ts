import liquidPreset from '../../modules/mint-lens/android/src/main/assets/em-liquid-app.json';
import type { ViewStyle } from 'react-native';

/**
 * 手机端用中性底色区分层次。在线标记、状态提示和内容有独立的语义色。
 * 液态玻璃的明暗、透明度与原生取景参数保持独立。
 */
// 录音和通话共用深色面板。
const voicePanel = '#27272a';
export const dictationRecording = { background: voicePanel, foreground: '#ffffff' } as const;

// Illustration palette shared with the desktop paper; intentionally unchanged in dark mode.
export const fileThrowArt = {
  paper: '#fffdf9', ink: '#7763cc', fold: '#c9bff5', star: '#ffcc65', glow: 'rgba(178, 149, 255, .25)',
} as const;

export const callColors = {
  panel: voicePanel, idle: '#aaaab0', active: '#ffffff', pressed: '#56565c', wave: '#d9d9df',
};

export const lightColors = {
  // ── 品牌与语义色 ──────────────────────────────
  chartSeries: '#486e98',
  accent: '#222225',
  accentHover: '#404045',
  success: '#17a34a', // --color-success
  successBg: '#f0fdf4', // --color-success-bg
  successSoft: 'rgba(28,28,32,0.066)',
  warning: '#d97706', // --color-warning
  danger: '#dc2626', // --color-danger
  dangerBg: '#fef2f2', // --color-danger-bg
  info: '#424249',
  infoSoft: '#ebebee',
  /** 委派通知状态三色（对标 macOS 红绿灯） */
  done: '#28c840', // --color-done
  interrupt: '#febc2e', // --color-interrupt
  fail: '#ff5f57', // --color-fail
  permissionOn: '#ed7482', // --color-permission-on（权限「完全访问」轨道玫红；PC 深色段未覆盖，两套同值）
  /** diff 行底色（PC `--color-diff-add` / `--color-diff-del`；亮色是实色） */
  diffAdd: '#d6f0de',
  diffRemove: '#fbdddd',

  // ── 文字 ────────────────────────────────────
  textPrimary: '#202022',
  textSelection: 'rgba(35,35,40,0.18)',
  textSecondary: '#545458',
  chatHeaderIcon: '#333336',
  chatHeaderIconPressed: '#6b6b70',
  chatTurnLine: '#000000',
  textMuted: '#64646b',
  textInverse: '#ffffff', // --color-text-inverse

  // ── 面与线 ──────────────────────────────────
  surface: '#e8e8ec',
  surfaceAlt: '#e5e5e9',
  voicePickerSurface: '#ffffff',
  settingsKeyBg: '#dedee4',
  settingsDeviceName: '#232325',
  switchOff: '#d5d5da',
  switchThumb: '#ffffff',
  settingsConnected: '#267860',
  settingsActionFill: '#252527',
  settingsActionText: '#fafafa',
  surfaceHover: '#c7c7cf',
  content: '#f2f2f4',
  recessContact: 'rgba(58,67,83,0.20)',
  recessShade: 'rgba(72,84,101,0.14)',
  recessLight: '#ffffff',
  sectionPill: '#28282b',
  sectionInk: '#ffffff',
  card: '#ffffff',
  cardAgent: '#e5e5e9',
  elevated: '#ffffff', // --color-elevated
  inputField: '#dedee4',
  border: 'transparent',
  borderLight: 'transparent',
  settingsDivider: 'transparent',
  black: '#000000', // 阴影/文字阴影基色

  // ── 内容区（代码 / 思考 / 命令 / 工具）────────────
  chatPanel: 'rgba(255,255,255,0.7)',
  chatInset: 'rgba(28,28,32,0.05)',
  inlineCodeBg: 'rgba(26,26,30,0.075)',
  chatCode: '#e5e5e9',
  chatDivider: 'rgba(28,28,30,0.09)',
  thinkingBody: '#f0f0f1',
  cmdBox: '#ededee',
  codeBlockBg: '#ededee',
  codeBlockHeader: '#e6e6e7',
  codeSurface: '#f5f5f6',
  toolTitle: '#707074',

  // ── 状态点 ──────────────────────────────────
  dotGray: '#bebec2',

  // MiBo 用户气泡取桌面项目会话的蓝色，回复气泡保持中性。
  agentBubbleBg: '#ffffff',
  miboReplyBubbleBg: '#ffffff',
  miboUserBubbleBg: '#E3F1FB',
  miboUserBubbleText: '#20242a',
  userBubbleBg: '#eaeaec',
  userBubbleText: '#242427',

  // ── 手机端自有色：PC index.css 无对应 token ──────────
  systemLabel: '#66666a',
  logText: '#5d5d61',
  projectChevron: '#64646b',
  chipBg: '#eeeeef',
  chipSelectedBg: '#e1e1e3',
  chipSelectedBorder: 'transparent',
  askBg: '#fff5d8',
  askText: '#4f4221',
  inputBorder: 'transparent',
  /** 玻璃层：liquid 更透、frosted 更实；rim/sheen 是 1px 光学边框与左上高光 */
  glassFill: 'rgba(255,255,255,0.28)',
  /** 液态玻璃底色：照模板 --ios-glass-fill(#e4eaf252) 取冷调，不用纯白——纯白在亮底上就是一块白板 */
  liquidFill: 'rgba(228,234,242,0.20)',
  liquidClearFill: 'rgba(0,0,0,' + liquidPreset.parameters.tintLight + ')',
  glassFillStrong: 'rgba(255,255,255,0.66)',
  glassRim: 'rgba(255,255,255,0.78)',
  glassSheen: 'rgba(255,255,255,0.40)',
  glassShadow: 'rgba(14,38,26,0.20)',
  /** 玻璃上的按压层：薄白光，避免灰底把玻璃压脏 */
  glassPress: 'rgba(255,255,255,0.50)',
  composerActive: 'rgba(25,25,28,0.09)',
  contextRingTrack: '#e1e1e3',
  contextRingProgress: '#48484c',
  /** 外观分段滑块的轨道与滑块（桌面端无此组件；结构取自 EasyEdit，色值按本app中性灰校准） */
  segmentBg: '#ececee',
  segmentThumb: '#ffffff',
  floatingActionIcon: '#232326',
  frostedSheetFill: 'rgba(248,250,248,0.78)',
  frostedSelection: 'rgba(255,255,255,0.62)',
  reactionPickerFill: 'rgba(248,252,250,0.80)',
  sheetBg: '#ffffff',
  sheetText: '#252528',
  overlay: 'rgba(15,15,17,0.3)',
  selectedRowBg: '#d9d9df',
  selectedRowBorder: 'transparent',
  scanFrameBorder: '#e8e8ea',
  scanOverlayText: '#ffffff', // 扫码页文字：压在**相机画面**上（不是 App 面），两套主题同值
  shortcutText: '#6c6c72',
  shortcutAction: '#323236',
  sectionLabel: '#65656b',
};

/** 主题配色表：键集与亮色一致（缺键编译报错）。 */
export type ThemeColors = { [K in keyof typeof lightColors]: string };

export const darkColors: ThemeColors = {
  // ── 品牌与语义色（PC 深色段下 accent 变灰白，但用户气泡不跟随 accent，见下方气泡段）──
  chartSeries: '#94b7db',
  accent: '#ededf0',
  accentHover: '#d9d9de',
  success: '#22c55e', // --color-success
  successBg: '#12361c', // --color-success-bg
  successSoft: 'rgba(236,236,240,0.096)',
  warning: '#f59e0b', // --color-warning
  danger: '#ef4444', // --color-danger
  dangerBg: '#361212', // --color-danger-bg
  info: '#c9c9d0',
  infoSoft: '#343437',
  done: '#24ad3a', // --color-done（深色下调暗一档）
  interrupt: '#e0a725', // --color-interrupt
  fail: '#ff5f57', // --color-fail
  permissionOn: '#ed7482', // PC 深色段未覆盖，与亮色同值
  // PC 深色段用 color-mix(success/danger 12%, transparent)：RN 无 color-mix，按同比例折成 rgba
  diffAdd: 'rgba(34,197,94,0.12)',
  diffRemove: 'rgba(239,68,68,0.12)',

  // ── 文字 ────────────────────────────────────
  textPrimary: '#e8e8ea',
  textSelection: 'rgba(240,240,245,0.22)',
  textSecondary: '#bdbdc1',
  chatHeaderIcon: '#e2e2e5',
  chatHeaderIconPressed: '#a2a2a8',
  chatTurnLine: '#ffffff',
  textMuted: '#afb0b6',
  textInverse: '#171719',

  // ── 面与线（外深内浅四级嵌套）──────────────────
  surface: '#252527',
  surfaceAlt: '#29292c',
  voicePickerSurface: '#232325',
  settingsKeyBg: '#343438',
  settingsDeviceName: '#e3e3e6',
  switchOff: '#505055',
  switchThumb: '#bdbdc3',
  settingsConnected: '#83c9b3',
  settingsActionFill: '#ededee',
  settingsActionText: '#18181a',
  surfaceHover: '#353538',
  content: '#141415',
  recessContact: 'transparent',
  recessShade: 'transparent',
  recessLight: 'transparent',
  sectionPill: '#424247',
  sectionInk: '#ffffff',
  card: '#202022',
  cardAgent: '#202022',
  elevated: '#202022',
  inputField: '#343438',
  border: 'transparent',
  borderLight: 'transparent',
  settingsDivider: 'transparent',
  black: '#000000', // 阴影基色

  // ── 内容区 ───────────────────────────────────
  chatPanel: 'rgba(255,255,255,0.055)',
  chatInset: 'rgba(236,236,238,0.07)',
  inlineCodeBg: 'rgba(235,235,237,0.085)',
  chatCode: '#303034',
  chatDivider: 'rgba(238,238,240,0.09)',
  thinkingBody: '#262628',
  cmdBox: '#262628',
  codeBlockBg: '#202022',
  codeBlockHeader: '#28282b',
  codeSurface: '#242425',
  toolTitle: '#a3a3a9',

  // ── 状态点 ──────────────────────────────────
  dotGray: '#6c6c73',

  // MiBo 用户气泡取桌面项目会话的蓝色，回复气泡保持中性。
  agentBubbleBg: '#202022',
  miboReplyBubbleBg: '#222225',
  miboUserBubbleBg: '#02253B',
  miboUserBubbleText: '#f6fafe',
  userBubbleBg: '#2b2b2f',
  userBubbleText: '#f0f0f2',

  // ── 手机端自有色：PC 无对应 token，按深色层级自配 ──────
  systemLabel: '#aeafb4',
  logText: '#b2b2b7',
  projectChevron: '#a9a9ad',
  chipBg: '#28282b',
  chipSelectedBg: '#3b3b3f',
  chipSelectedBorder: 'transparent',
  askBg: '#2a2415', // 提问卡底：亮色暖黄 #fff5d8 → 暖黄暗调
  askText: '#e3d6b4', // 提问卡文字：亮色 #4f4221 → 暖白，与暖底配套
  inputBorder: 'transparent',
  glassFill: 'rgba(255,255,255,0.10)',
  liquidFill: 'rgba(255,255,255,0.04)',
  liquidClearFill: 'rgba(0,0,0,' + liquidPreset.parameters.tintDark + ')',
  // 深色玻璃用「薄白」而不是「深灰」：深灰叠加在暗背景上会把面板压成一块黑板，
  // 实测面板内外只差 10 个灰阶，完全没有材质感
  glassFillStrong: 'rgba(255,255,255,0.06)',
  glassRim: 'rgba(255,255,255,0.22)',
  glassSheen: 'rgba(255,255,255,0.22)',
  glassShadow: 'rgba(0,0,0,0.55)',
  glassPress: 'rgba(255,255,255,0.07)',
  composerActive: 'rgba(235,235,239,0.13)',
  contextRingTrack: '#444448',
  contextRingProgress: '#d8d8dc',
  segmentBg: '#29292c',
  segmentThumb: '#404045',
  floatingActionIcon: '#ededf0',
  frostedSheetFill: 'rgba(26,29,28,0.83)',
  frostedSelection: 'rgba(255,255,255,0.10)',
  reactionPickerFill: 'rgba(28,41,45,0.84)',
  sheetBg: '#27272a',
  sheetText: '#ececee',
  overlay: 'rgba(0,0,0,0.48)',
  selectedRowBg: '#424247',
  selectedRowBorder: 'transparent',
  // 扫码页两色不随主题变：取景框与标题压在相机画面上，背景不是 App 的面（深浅色下都得看得清）
  scanFrameBorder: '#e8e8ea',
  scanOverlayText: '#ffffff',
  shortcutText: '#aaaab1',
  shortcutAction: '#dadade',
  sectionLabel: '#aeaeb3',
};

/** 字号（px）。阅读区档（body/detail/caption/code）与 UI 档（xxs~lg）并存，镜像 PC 两套语义。 */
export const fontSize = {
  xxs: 10, // --text-2xs / --text-meta
  ui11: 11, // --text-11
  code: 11, // --text-code
  caption: 12, // --text-caption
  xs: 12, // --text-xs
  sm: 13, // --text-sm
  detail: 13, // --text-detail
  body: 14, // --text-body
  base: 15, // --text-base
  md: 16,
  title: 17,
  lg: 18, // --text-lg
  xl: 20,
  xxl: 22,
  display: 42, // 品牌字标 / 配对码
} as const;

/** 间距（px），镜像 PC 的 --s1…--s16。 */
export const space = {
  s1: 4,
  s2: 8,
  s3: 12,
  s4: 16,
  s6: 24,
  s8: 32,
  s12: 48,
  s16: 64,
} as const;

/**
 * 聊天区统一左右内边距（= s4）。
 *
 * **消息列、状态行、后台任务条、提问卡、输入卡都用这一个值**，左边界才会是一条线。
 *
 * 注意这不是照搬桌面端：桌面端 `.statusbar` / `.input-card` / 各提示条共用
 * `--chat-content-inset`（= s16 + 75px，卡片居中后的左沿），**消息列另有自己的列内边距**
 * （有 avatar 槽，`calc(s8 + s4)`）——两者在宽屏上本来就不齐，是刻意的。
 * 手机端没有头像槽、卡片也不居中，少一层结构，同屏只该有一条左边线：
 * 曾经各写各的（消息 14 / 状态行 20 / 后台条 16 / 提问卡 10 / 输入卡 16），
 * 五条边界并排就是「对不齐」的来源。新增贴在聊天页底部/顶部的块请复用这个常量。
 */
export const chatInset = space.s4;

export const miboNeutral = {
  light: { textSecondary: lightColors.textSecondary, textMuted: lightColors.textMuted },
  dark: { textSecondary: darkColors.textSecondary, textMuted: darkColors.textMuted },
} as const;

// 单色底上用亮度差凸显选中图标，MiBo 线稿在两种主题下均使用黑色。
export const bottomTabColors = {
  light: { idleInk: lightColors.textSecondary, selectedInk: lightColors.black, selectedFill: lightColors.elevated },
  dark: { idleInk: darkColors.textSecondary, selectedInk: lightColors.black, selectedFill: darkColors.settingsActionFill },
} as const;

export const chatParagraph = { fontSize: fontSize.body, lineHeight: 22 } as const;
export const miboChatParagraph = { fontSize: fontSize.base, lineHeight: 23 } as const;

export const radius = {
  lg: 8,
  full: 9999,
} as const;

/** 阴影分组：镜像 PC 的 --shadow-xs/sm/md/lg（RN 的 shadowRadius 对应 CSS blur-radius）。 */
export type ThemeShadow = {
  sm: ViewStyle;
  md: ViewStyle;
  lg: ViewStyle;
};

/** 亮色阴影：PC 亮色段是 5% 淡影。 */
export const lightShadow: ThemeShadow = {
  sm: {
    shadowColor: '#000000',
    shadowOpacity: 0.05,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  md: {
    shadowColor: '#000000',
    shadowOpacity: 0.07,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  lg: {
    shadowColor: '#000000',
    shadowOpacity: 0.1,
    shadowRadius: 28,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
};

/**
 * 深色阴影：几何与亮色一致，压重到 PC 深色段（--shadow-sm/md/lg 是 0.5/0.6/0.7）的量级——
 * 深底上淡影等于没有，浮层分层要靠它。PC 深色那层 `inset 0 1px 0` 顶部内高光 RN 表达不了，略去。
 */
export const darkShadow: ThemeShadow = {
  sm: { ...lightShadow.sm, shadowOpacity: 0.5, elevation: 3 },
  md: { ...lightShadow.md, shadowOpacity: 0.6, elevation: 6 },
  lg: { ...lightShadow.lg, shadowOpacity: 0.7, elevation: 10 },
};
