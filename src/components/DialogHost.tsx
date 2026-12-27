import { useSyncExternalStore } from 'react';
import { Keyboard, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { CircleAlert, MonitorOff, TriangleAlert } from 'lucide-react-native';
import { Text } from './Typography';
import { PressableScale } from './PressableScale';
import { useReduceMotion } from './useReduceMotion';
import { closeDialog, currentDialog, subscribeDialogs } from './dialogs';
import { useTheme } from '../theme/theme-context';
import { fontSize, radius, space } from '../theme/tokens';

export function DialogHost() {
  const dialog = useSyncExternalStore(subscribeDialogs, currentDialog);
  const { colors, ready } = useTheme();
  const reduced = useReduceMotion();
  if (!ready || !dialog) return null;
  const cancel = () => closeDialog(dialog.id);
  const destructive = dialog.actions.some(action => action.style === 'destructive');
  const Icon = dialog.connection ? MonitorOff : destructive ? TriangleAlert : CircleAlert;
  return <Modal transparent visible statusBarTranslucent navigationBarTranslucent
    onRequestClose={cancel} onShow={Keyboard.dismiss} animationType={reduced ? 'none' : 'fade'}>
    <SafeAreaProvider>
      <SafeAreaView style={[styles.overlay, { backgroundColor: colors.overlay }]}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={cancel} />
        <View key={dialog.id} accessibilityViewIsModal style={[styles.card, { backgroundColor: colors.sheetBg }]}>
          <ScrollView style={styles.body} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <View style={[styles.icon, { backgroundColor: destructive ? colors.dangerBg : colors.surfaceAlt }]}>
              <Icon size={22} color={destructive ? colors.danger : colors.textPrimary} />
            </View>
            <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[styles.title, { color: colors.textPrimary }]}>{dialog.title}</Text>
            {!!dialog.message && <Text selectable style={[styles.message, { color: colors.textSecondary }]}>{dialog.message}</Text>}
          </ScrollView>
          <View style={styles.actions}>
            {dialog.actions.map((action, index) => {
              const danger = action.style === 'destructive';
              const secondary = action.style === 'cancel';
              return <PressableScale key={index} accessibilityLabel={action.text}
                style={styles.button} innerStyle={[styles.surface, { backgroundColor: danger ? colors.dangerBg : secondary ? colors.surfaceAlt : colors.settingsActionFill }]}
                onPress={() => closeDialog(dialog.id, index)}>
                {pressed => <Text style={[styles.label, { opacity: pressed ? 0.7 : 1,
                  color: danger ? colors.danger : secondary ? colors.textPrimary : colors.settingsActionText }]}>{action.text}</Text>}
              </PressableScale>;
            })}
          </View>
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  </Modal>;
}
const styles = StyleSheet.create({
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.s6 },
  card: { width: '100%', maxWidth: 356, maxHeight: '100%', borderRadius: space.s6, padding: space.s4, gap: space.s4 },
  body: { flexGrow: 0, flexShrink: 1 },
  content: { padding: space.s2, gap: space.s3 },
  icon: { width: 42, height: 42, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: fontSize.title, fontWeight: '700', lineHeight: 26 },
  message: { fontSize: fontSize.base, lineHeight: 23 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s2 },
  button: { flexGrow: 1, flexBasis: 112, minHeight: 46 },
  surface: { borderRadius: radius.full, paddingHorizontal: space.s3, paddingVertical: space.s2 },
  label: { textAlign: 'center', fontSize: fontSize.body, fontWeight: '600' },
});
