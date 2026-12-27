import { BottomPull, listOverScrollMode } from '../components/BottomPull';
import type { RefObject } from 'react';
import { BlurTargetView } from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AmbientBackground } from '../components/AmbientBackground';
import { FlatList, RefreshControl, StyleSheet, View, type ViewInstance } from 'react-native';
import { Text } from '../components/Typography';
import { FloatingHeader, HEADER_HEIGHT } from '../components/Header';
import { NewSessionFab } from '../components/NewSessionFab';
import { ProjectTitle } from '../components/ProjectTitle';
import { SessionRow } from '../components/SessionRow';
import { isProjectSessionRunning, type ProjectSessionActivity } from '../session/project-session-activity';
import { useVisibleSessionActivity } from '../session/useProjectSessionActivity';
import type { OpenProject, SessionListItem } from '../protocol/types';
import { makeCommonStyles } from '../theme/commonStyles';
import type { ThemeColors } from '../theme/tokens';
import { listBottomPadding, tabBarHeight } from '../theme/layout';
import { MistNeutralScope, useTheme, useThemedStyles } from '../theme/theme-context';
import type { ConnectionStatus } from '../types';

type SessionsScreenProps = {
  blurTarget: RefObject<ViewInstance | null>;
  project: OpenProject | null;
  activity: ProjectSessionActivity;
  connection: ConnectionStatus;
  sessions: SessionListItem[];
  refreshing: boolean;
  onRefresh: () => void;
  bottomInset?: number;
  onOpenSettings?: () => void;
  onBack: () => void;
  onSwitchProject: () => void;
  onOpenSession: (session: SessionListItem) => void;
  onLongPressSession: (session: SessionListItem) => void;
  onNewSession: () => void;
};

/**
 * 二级：某个项目的会话列表。
 *
 * 归档会话仍保留在电脑上，不进入手机的会话列表。
 */
export function SessionsScreen(props: SessionsScreenProps) {
  return <MistNeutralScope><SessionsScreenBody {...props} /></MistNeutralScope>;
}

function SessionsScreenBody(props: SessionsScreenProps) {
  const insets = useSafeAreaInsets();
  const { project, connection, sessions, bottomInset = tabBarHeight } = props;
  const styles = useThemedStyles(makeStyles);
  const commonStyles = useThemedStyles(makeCommonStyles);
  const { colors } = useTheme();
  const status = useVisibleSessionActivity(props.activity, connection === 'connected' ? project?.id : undefined);
  const visible = sessions.filter((item) => !item.archivedAt);

  return <View style={commonStyles.fill}>
    <BlurTargetView ref={props.blurTarget} style={commonStyles.fill}>
      <AmbientBackground style={{ bottom: -insets.bottom }} />
      <BottomPull>
        <FlatList
          overScrollMode={listOverScrollMode}
          style={styles.listFlex}
          data={visible}
          keyExtractor={(item) => item.sessionId}
          contentContainerStyle={[styles.list, { paddingTop: insets.top + HEADER_HEIGHT + 4, paddingBottom: listBottomPadding(bottomInset, !!project) }]}
          refreshControl={<RefreshControl progressViewOffset={insets.top + HEADER_HEIGHT} refreshing={props.refreshing} onRefresh={props.onRefresh}
            progressBackgroundColor={colors.card} tintColor={colors.textMuted} colors={[colors.textMuted]} />}
          ListEmptyComponent={<Text style={commonStyles.empty}>当前项目还没有会话</Text>}
          renderItem={({ item }) => <SessionRow session={item}
            running={connection === 'connected' && isProjectSessionRunning(item, status)}
            onPress={() => props.onOpenSession(item)} onLongPress={() => props.onLongPressSession(item)} />}
        />
      </BottomPull>
    </BlurTargetView>
    <FloatingHeader solidSettings topInset={insets.top} blurTarget={props.blurTarget}
      onBack={props.onBack} onOpenSettings={props.onOpenSettings}
      title={<ProjectTitle name={project?.name ?? '选择项目'} status={connection} onPress={props.onSwitchProject} />}
    />
    {!!project && <NewSessionFab onPress={props.onNewSession} bottomInset={bottomInset} blurTarget={props.blurTarget} />}
  </View>;
}

const makeStyles = (_colors: ThemeColors) => StyleSheet.create({
  listFlex: { flex: 1 },
  list: { flexGrow: 1 },
});
