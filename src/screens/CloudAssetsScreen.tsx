import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Header } from '../components/Header';
import { Text } from '../components/Typography';
import { useThemedStyles } from '../theme/theme-context';
import { fontSize, space, type ThemeColors } from '../theme/tokens';

export function FeatureHubScreen({ bottomInset }: { bottomInset: number }) {
  const { top } = useSafeAreaInsets();
  const styles = useThemedStyles(makeStyles);
  return <View style={[styles.page, { paddingTop: top, paddingBottom: bottomInset }]}>
    <Header title="功能" />
    <View style={styles.empty}>
      <Text style={styles.hint}>更多功能即将上线</Text>
    </View>
  </View>;
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  page: { flex: 1 },
  empty: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: space.s4 },
  hint: { color: colors.textMuted, fontSize: fontSize.body, textAlign: 'center' },
});
