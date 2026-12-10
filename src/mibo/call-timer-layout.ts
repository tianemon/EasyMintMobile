export const callPanelHorizontalPadding = 2;

/** Timer digits must not change the measured panel width. Only accessibility font scale may resize it. */
export function callTimerLayout(fontScale: number) {
  const timerWidth = Math.ceil(32 * Math.max(1, Math.min(1.6, fontScale)));
  return { timerWidth, panelWidth: 2 * 48 + timerWidth + 2 * callPanelHorizontalPadding };
}
