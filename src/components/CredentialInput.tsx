import { useEffect, useRef, useState } from 'react';
import { AppState, Modal, Pressable, ScrollView, StyleSheet, View, type TextInputProps } from 'react-native';
import { Eye, EyeOff } from 'lucide-react-native';
import { Text, TextInput } from './Typography';
import { useTheme } from '../theme/theme-context';

type ReadLocal = () => Promise<string>;
type EyeProps = { label: string; readLocal?: ReadLocal; draft?: string; disabled?: boolean };

// Keep the preview separate from the editor: even a saved key can never become a pending update.
export function CredentialEye({ label, readLocal, draft, disabled }: EyeProps) {
  const { colors } = useTheme();
  const [preview, setPreview] = useState<string>();
  const request = useRef(0);
  function hide() { ++request.current; setPreview(undefined); }
  useEffect(() => {
    if (preview === undefined) return;
    const subscription = AppState.addEventListener('change', state => { if (state !== 'active') hide(); });
    const timer = setTimeout(hide, 15000);
    return () => { clearTimeout(timer); subscription.remove(); ++request.current; };
  }, [preview !== undefined]);
  useEffect(() => { hide(); }, [draft, disabled]);
  async function show() {
    if (disabled || (!draft && !readLocal)) return;
    const id = ++request.current;
    setPreview('读取中…');
    let value: string | undefined;
    try { value = draft || await readLocal?.(); } catch { /* Never render storage errors. */ }
    if (id === request.current && AppState.currentState === 'active') setPreview(value || '无法读取密钥');
  }
  if (disabled || (!draft && !readLocal)) return null;
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel={'显示' + label} onPress={show} style={styles.eye}>
      <Eye size={18} color={colors.textSecondary} />
    </Pressable>
    {preview !== undefined && <Modal transparent onRequestClose={hide}>
      <View style={[styles.overlay, { backgroundColor: colors.overlay }]}>
        <Pressable accessibilityLabel="隐藏密钥" style={StyleSheet.absoluteFill} onPress={hide}/>
        <View style={[styles.sheet, { backgroundColor: colors.surface }]}>
          <View style={styles.row}>
            <Text style={[styles.input, { color: colors.textSecondary }]}>{label}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={'隐藏' + label} onPress={hide} style={styles.eye}>
              <EyeOff size={18} color={colors.textSecondary} />
            </Pressable>
          </View>
          <ScrollView><Text style={{ color: colors.textPrimary }}>{preview}</Text></ScrollView>
        </View>
      </View>
    </Modal>}
  </>;
}

export const hostKeyHelp = '保存在当前 MiBo 主机。保存后本机只能查看配置状态和长度，不能读回原密钥。';

export function credentialMask(length?: number) {
  return length && Number.isSafeInteger(length) && length > 0 && length <= 65536 ? '•'.repeat(length) : '已配置';
}

export function CredentialInput({ configured, savedLength, readLocal, inline, style, placeholder, ...input }:
  TextInputProps & { configured: boolean; savedLength?: number; readLocal?: ReadLocal; inline?: boolean }) {
  // Keep the normal IME and its paste menu. Dots are display-only, never editable or saved.
  const field = useRef<TextInput>(null);
  const [focused, setFocused] = useState(false);
  const editing = focused && input.editable !== false;
  useEffect(() => {
    if (!focused) return;
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') {
        field.current?.blur();
        setFocused(false);
      }
    });
    return () => subscription.remove();
  }, [focused]);
  const hint = input.value ? credentialMask(input.value.length) : configured ? credentialMask(savedLength) : placeholder;
  return <View style={[styles.row, inline && styles.input]}>
    <TextInput {...input} ref={field} multiline={false} style={[style, styles.input]} autoCorrect={false} autoCapitalize="none" autoComplete="off" importantForAutofill="no"
      value={editing ? input.value : ''} placeholder={editing ? placeholder : hint}
      onFocus={event => { setFocused(true); input.onFocus?.(event); }}
      onBlur={event => { setFocused(false); input.onBlur?.(event); }} />
    <CredentialEye label={input.accessibilityLabel ?? '密钥'} disabled={input.editable === false}
      draft={input.value} readLocal={configured ? readLocal : undefined} />
  </View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  input: { flex: 1, minWidth: 0 },
  eye: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20 },
  sheet: { width: '100%', maxWidth: 440, maxHeight: '65%', paddingHorizontal: 16, paddingBottom: 20, borderRadius: 16 },
});
