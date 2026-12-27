import { BottomPull, listOverScrollMode } from '../components/BottomPull';
import { useRef } from 'react';
import { BlurTargetView } from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AmbientBackground } from '../components/AmbientBackground';
import { FlatList, StyleSheet, View, type ViewInstance } from 'react-native';
import { Text } from '../components/Typography';
import { FloatingHeader, HEADER_HEIGHT } from '../components/Header';
import { ProjectRow } from '../components/SessionRow';
import type { ConnectionStatus } from '../types';
import type { OpenProject } from '../protocol/types';
import { makeCommonStyles } from '../theme/commonStyles';
import type { ThemeColors } from '../theme/tokens';
import { fontSize } from '../theme/tokens';
import { tabBarHeight } from '../theme/layout';
import { MistNeutralScope, useThemedStyles } from '../theme/theme-context';

type ProjectsScreenProps = {
  projects: OpenProject[];
  connection: ConnectionStatus;
  bottomInset?: number;
  onOpenSettings?: () => void;
  onBack: () => void;
  onOpenProject: (project: OpenProject) => void;
};

/** 电脑端全部项目（未打开的点击后由桌面端开窗口） */
export function ProjectsScreen(props: ProjectsScreenProps) {
  return <MistNeutralScope><ProjectsScreenBody {...props} /></MistNeutralScope>;
}

function ProjectsScreenBody({ projects, connection, onBack, onOpenProject, onOpenSettings, bottomInset = tabBarHeight }: ProjectsScreenProps) {
  const styles = useThemedStyles(makeStyles);
  const statusLabel = connection === 'connected' ? '已连接' : connection === 'connecting' ? '连接中' : '已断开';
  const insets = useSafeAreaInsets();
  const blurTarget = useRef<ViewInstance>(null);
  const commonStyles = useThemedStyles(makeCommonStyles);
  return <View style={commonStyles.fill}>
    <BlurTargetView ref={blurTarget} style={commonStyles.fill}>
      <AmbientBackground style={{ bottom: -insets.bottom }} />
      <BottomPull>
        <FlatList
          overScrollMode={listOverScrollMode}
          style={styles.listFlex}
          data={projects}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ paddingTop: insets.top + HEADER_HEIGHT + 4, paddingBottom: bottomInset + 20 }}
          ListEmptyComponent={<Text style={commonStyles.empty}>没有可访问的项目</Text>}
          renderItem={({ item }) => <ProjectRow project={item} onPress={() => onOpenProject(item)} />}
        />
      </BottomPull>
    </BlurTargetView>
    <FloatingHeader solidSettings topInset={insets.top} blurTarget={blurTarget} title={<><Text style={styles.title}>项目</Text><Text numberOfLines={1} style={[styles.status, connection === 'connected' && styles.online]}>{statusLabel}</Text></>}
      onBack={onBack} onOpenSettings={onOpenSettings} />
  </View>;
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  listFlex: { flex: 1 },
  title: { color: colors.textPrimary, fontSize: fontSize.base, fontWeight: '600' },
  status: { color: colors.textSecondary, fontSize: fontSize.caption },
  online: { color: colors.settingsConnected },
});
