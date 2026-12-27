import { darkColors, lightColors, type ThemeColors } from './tokens';

// 编辑器可独立选明暗。一次提供两套变量，切换主题时不重载文稿或打断输入。
function surface(colors: ThemeColors, dark: boolean) {
  return `
    .pp-root[data-mobile="true"][data-look="classic"][data-dark="${dark}"][data-section] {
      --pp-bg: ${colors.content};
      --pp-paper: ${colors.card};
      --pp-fg: ${colors.textPrimary};
      --pp-sub: ${colors.textSecondary};
      --pp-low: ${colors.textMuted};
      --pp-soft: ${colors.surfaceAlt};
      --pp-over: ${colors.surfaceHover};
      --pp-tone: ${colors.accent};
      --pp-solid: ${colors.settingsActionFill};
      --pp-inverse: ${colors.settingsActionText};
      --pp-tint: ${colors.selectedRowBg};
      --pp-navigation: ${colors.navigationSurface};
      --pp-day-bar: ${colors.chartSeries};
    }`;
}

// 仅影响手机默认外观。柱状图和分类色独立于操作色，保留纸张、插图及用户选择的其他主题。
const style = `<style>
  ${surface(lightColors, false)}
  ${surface(darkColors, true)}
  .pp-root[data-mobile="true"][data-look="classic"] .life-actions,
  .pp-root[data-mobile="true"][data-look="classic"] .life-heading > .pp-btn:first-child:not(:hover,:focus-visible,:active) {
    background: var(--pp-navigation);
    border-radius: 999px;
  }
  .pp-root[data-mobile="true"][data-look="classic"] .lg-days button:not(:last-child) i {
    background: var(--pp-day-bar);
  }
</style>`;

export function withMobilePalette(editor: string) {
  return editor.replace('</head>', style + '</head>');
}
