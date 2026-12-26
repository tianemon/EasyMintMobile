import type { RefObject } from 'react';
import { Modal, Pressable, StyleSheet, View, type ViewInstance } from 'react-native';
import { Text, TextInput } from '../components/Typography';
import { Button } from '../components/Button';
import { Glass } from '../components/Glass';
import type { SessionListItem } from '../protocol/types';
import type { ThemeColors } from '../theme/tokens';
import { fontSize, radius } from '../theme/tokens';
import { MistNeutralScope, useTheme, useThemedStyles } from '../theme/theme-context';

type SessionMenuModalProps = {
  blurTarget: RefObject<ViewInstance | null>;
  visible: boolean;
  session: SessionListItem | null;
  renameTitle: string;
  onRenameTitleChange: (value: string) => void;
  /** 点遮罩关闭：同时清掉选中的会话 */
  onDismiss: () => void;
  /** 系统返回键关闭：只关弹层 */
  onRequestClose: () => void;
  onRename: () => void;
  onTogglePin: () => void;
};

/** 长按会话行弹出的会话操作弹层（重命名 / 置顶） */
export function SessionMenuModal(props: SessionMenuModalProps) {
  return <MistNeutralScope><SessionMenuModalBody {...props} /></MistNeutralScope>;
}

function SessionMenuModalBody(props: SessionMenuModalProps) {
  const { session, renameTitle } = props;
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  return <Modal transparent visible={props.visible} animationType="fade" onRequestClose={props.onRequestClose}>
    <View style={styles.menuOverlay}><Pressable style={StyleSheet.absoluteFill} onPress={props.onDismiss} />
      <Glass variant="frosted" radius={20} blur blurTarget={props.blurTarget} fill={colors.frostedSheetFill} style={styles.messageMenu} contentStyle={styles.menuContent}>
        <Text style={styles.messageMenuTitle}>会话操作</Text>
        {!!session && <>
          <TextInput style={styles.input} value={renameTitle} onChangeText={props.onRenameTitleChange} placeholder="会话标题" placeholderTextColor={colors.textMuted} />
          <Button label="保存标题" secondary disabled={!renameTitle.trim() || renameTitle.trim() === session.title} onPress={props.onRename} />
          <Button label={session.pinnedAt ? '取消置顶' : '置顶会话'} secondary onPress={props.onTogglePin} />
        </>}
      </Glass>
    </View>
  </Modal>;
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  menuOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.overlay },
  messageMenu: { marginHorizontal: 10, marginBottom: 14 },
  menuContent: { padding: 18, gap: 10 },
  input: {
    minHeight: 46, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10,
    backgroundColor: colors.inputField, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.borderLight,
    color: colors.textPrimary, fontSize: fontSize.body,
  },
  messageMenuTitle: { color: colors.sheetText, fontSize: fontSize.title, fontWeight: '700', marginBottom: 2 },
});
