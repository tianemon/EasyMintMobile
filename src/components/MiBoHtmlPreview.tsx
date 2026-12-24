import { memo, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';
import { Text } from './Typography';
import { allowPreviewNavigation, htmlPreviewDocument } from '../mibo/html-preview';
import { darkColors, fontSize, space } from '../theme/tokens';

export const MiBoHtmlPreview = memo(function MiBoHtmlPreview({ html }: { html: string }) {
  const source = useMemo(() => ({ html: htmlPreviewDocument(html), baseUrl: 'about:blank' }), [html]);
  const [failed, setFailed] = useState(false);
  const fail = () => setFailed(true);
  if (failed) return <Text accessibilityRole="alert" style={styles.error}>页面预览失败，请重新打开或保存原文件。</Text>;
  return (
    <WebView
      style={styles.page}
      source={source}
      originWhitelist={['*']}
      onShouldStartLoadWithRequest={allowPreviewNavigation}
      onError={fail}
      onRenderProcessGone={fail}
      onContentProcessDidTerminate={fail}
      allowFileAccess={false}
      allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false}
      mixedContentMode="never"
      javaScriptCanOpenWindowsAutomatically={false}
      setSupportMultipleWindows={false}
      thirdPartyCookiesEnabled={false}
      sharedCookiesEnabled={false}
      domStorageEnabled={false}
      cacheEnabled={false}
      geolocationEnabled={false}
    />
  );
});

const styles = StyleSheet.create({
  page: { flex: 1 },
  error: { color: darkColors.textSecondary, padding: space.s4, fontSize: fontSize.body },
});
