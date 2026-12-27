import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useMiBoPanel } from './useMiBoPanel';
import { Text } from '../components/Typography';
import { ListRow } from '../components/ListRow';
import { MarkdownView } from '../components/markdown/MarkdownView';
import type { MintBotMessage, MintBotTaskState, MintBotTaskSummary, MintBotTopicSummary, MintBotTopicView } from '../mibo/types';
import { makeCommonStyles } from '../theme/commonStyles';
import type { ThemeColors } from '../theme/tokens';
import { chatInset, fontSize, radius, space } from '../theme/tokens';
import { useTheme, useThemedStyles } from '../theme/theme-context';

const TOPIC_STATE_LABELS: Record<MintBotTopicSummary['state'], string> = {
  running: '进行中', waiting: '等结果', completed: '已完成', ended: '已结束',
};
const TASK_STATE_LABELS: Record<MintBotTaskState, string> = {
  recorded: '已登记', submitted: '已提交', received: '已接收', running: '执行中', queued: '排队中',
  stopping: '停止中', stopped: '已停止', uncertain: '结果待确认', result: '有结果', failed: '失败',
  interrupted: '已打断', waiting: '等待中', attention: '需要关注',
};

export type MiBoTaskDetail =
  | { kind: 'topic'; view: MintBotTopicView }
  | { kind: 'task'; task: MintBotTaskSummary; conversation: MintBotMessage[] };

type MiBoTasksProps = {
  active: boolean;
  rpc: <T>(method: string, args?: unknown[]) => Promise<T> | undefined;
  /** 任务/主题有变化时由外部递增，触发重新拉列表 */
  revision: number;
  /** 详情由外部持有：Android 返回键要先关详情，而不是把整个 MiBo tab 切走 */
  detail?: MiBoTaskDetail;
  onDetailChange: (detail?: MiBoTaskDetail) => void;
  /** 从聊天里的「↪ 话题」跳进来时直接打开这个主题 */
  initialTopicId?: string;
  /** 跳转消费掉之后通知外部清掉，免得同一话题再点一次没反应 */
  onTopicOpened?: () => void;
};

/** MiBo 任务面板：主题与任务两张清单，点进去看过程与对话。 */
export function MiBoTasks({ active, rpc, revision, detail: selected, onDetailChange, initialTopicId, onTopicOpened }: MiBoTasksProps) {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const commonStyles = useThemedStyles(makeCommonStyles);
  const [topics, setTopics] = useState<MintBotTopicSummary[]>([]);
  const [tasks, setTasks] = useState<MintBotTaskSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const detailPage = useMiBoPanel(selected, 'detail');
  const detail = detailPage.displayed;
  // 退出动画期间组件仍在；旧请求（包括连续点两个条目）不能把详情重新打开。
  const request = useRef(0);
  useLayoutEffect(() => () => { request.current++; }, [active, rpc]);

  const load = useCallback(async () => {
    if (!rpc) return;
    try {
      const [nextTopics, nextTasks] = await Promise.all([
        rpc<MintBotTopicSummary[]>('topics'),
        rpc<MintBotTaskSummary[]>('tasks'),
      ]);
      setTopics(nextTopics ?? []);
      setTasks(nextTasks ?? []);
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally { setLoading(false); }
  }, [rpc]);

  useEffect(() => { if (active) void load(); }, [active, load, revision]);

  const openTopic = useCallback(async (id: string) => {
    const ticket = ++request.current;
    try {
      const view = await rpc<MintBotTopicView>('topic', [{ topicId: id, historyLimit: 80 }]);
      if (ticket === request.current && view) onDetailChange({ kind: 'topic', view });
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  }, [rpc, onDetailChange]);

  const scheduleTopicId = active && selected?.kind === 'topic' ? selected.view.topic.scheduleId : undefined;
  useEffect(() => {
    if (!scheduleTopicId) return;
    let current = true;
    void rpc<MintBotTopicView>('topic', [{ topicId: scheduleTopicId, historyLimit: 80 }])
      ?.then((view) => { if (current && view) onDetailChange({ kind: 'topic', view }); })
      .catch((reason) => { if (current) setError(reason instanceof Error ? reason.message : String(reason)); });
    return () => { current = false; };
  }, [rpc, revision, scheduleTopicId, onDetailChange]);

  // 聊天里点「↪ 话题」跳进来：直接把这个主题的详情打开（桌面端 topicJump 同款）
  useEffect(() => {
    if (!active || !initialTopicId) return;
    void openTopic(initialTopicId);
    onTopicOpened?.();
  }, [active, initialTopicId, onTopicOpened, openTopic]);

  const openTask = useCallback(async (task: MintBotTaskSummary) => {
    const ticket = ++request.current;
    try {
      const conversation = await rpc<MintBotMessage[]>('task-conversation', [{ taskId: task.id, runId: task.runId }]);
      if (ticket === request.current) onDetailChange({ kind: 'task', task, conversation: conversation ?? [] });
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  }, [rpc, onDetailChange]);

  const stopTask = useCallback(async (task: MintBotTaskSummary) => {
    const ticket = ++request.current;
    try { await rpc('stop-task', [{ taskId: task.id, runId: task.runId }]); }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    if (ticket !== request.current) return;
    onDetailChange(undefined);
    void load();
  }, [rpc, load, onDetailChange]);

  return <View style={commonStyles.fill}>
    <Animated.View style={[commonStyles.fill, detailPage.underlay]} pointerEvents={detail ? 'none' : 'auto'}
      accessibilityElementsHidden={!!detail} importantForAccessibility={detail ? 'no-hide-descendants' : 'auto'}>
      {loading ? <View style={commonStyles.center}><ActivityIndicator color={colors.textSecondary} /></View> : (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
          {!!error && <Text role="alert" style={styles.error}>{error}</Text>}
          <Text style={styles.section}>主题</Text>
          {topics.length === 0 && <Text style={commonStyles.muted}>暂无主题</Text>}
          {topics.map(topic => (
            <ListRow key={topic.id} flat title={topic.title}
              subtitle={topic.scheduleId ? topic.summary : `${TOPIC_STATE_LABELS[topic.state]}${topic.summary ? ` · ${topic.summary}` : ''}`}
              titleLines={1} subtitleLines={2} onPress={() => void openTopic(topic.id)} />
          ))}
          <Text style={styles.section}>任务</Text>
          {tasks.length === 0 && <Text style={commonStyles.muted}>暂无任务</Text>}
          {tasks.map(task => (
            <ListRow key={`${task.id}-${task.runId}`} flat title={task.title}
              subtitle={`${TASK_STATE_LABELS[task.state]}${task.projectName ? ` · ${task.projectName}` : ''}`}
              titleLines={1} subtitleLines={1} onPress={() => void openTask(task)} />
          ))}
        </ScrollView>
      )}
    </Animated.View>
    {detail && <Animated.View style={[StyleSheet.absoluteFill, detailPage.panel]}
      pointerEvents={selected ? 'auto' : 'none'} accessibilityElementsHidden={!selected}
      importantForAccessibility={selected ? 'auto' : 'no-hide-descendants'}>
      {detail.kind === 'topic' ? (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
          {!!error && <Text role="alert" style={styles.error}>{error}</Text>}
          <Text style={styles.detailTitle}>{detail.view.topic.title}</Text>
          <Text style={commonStyles.muted}>{TOPIC_STATE_LABELS[detail.view.topic.state]}</Text>
          {!!detail.view.topic.summary && <MarkdownView text={detail.view.topic.summary} />}
          {detail.view.topic.progress.map((item) => (
            <View key={item.id} style={styles.card}>
              <MarkdownView text={item.text} />
            </View>
          ))}
          <Pressable style={styles.back} onPress={() => onDetailChange(undefined)}><Text style={styles.backText}>返回</Text></Pressable>
        </ScrollView>
      ) : (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
          <Text style={styles.detailTitle}>{detail.task.title}</Text>
          <Text style={commonStyles.muted}>{TASK_STATE_LABELS[detail.task.state]}{detail.task.projectName ? ` · ${detail.task.projectName}` : ''}</Text>
          <MarkdownView text={detail.task.instruction} />
          {detail.conversation.map((message, index) => (
            <View key={`${index}-${message.role}`} style={styles.card}>
              <Text style={styles.role}>{message.role === 'user' ? '你' : 'MiBo'}</Text>
              {!!message.text && <MarkdownView text={message.text} />}
            </View>
          ))}
          <View style={styles.actions}>
            <Pressable style={styles.back} onPress={() => onDetailChange(undefined)}><Text style={styles.backText}>返回</Text></Pressable>
            <Pressable style={styles.stop} onPress={() => void stopTask(detail.task)}><Text style={styles.stopText}>停止</Text></Pressable>
          </View>
        </ScrollView>
      )}
    </Animated.View>}
  </View>;
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: chatInset, paddingBottom: space.s8, gap: space.s2 },
  section: { marginTop: space.s4, color: colors.textMuted, fontSize: fontSize.caption, fontWeight: '600' },
  detailTitle: { color: colors.textPrimary, fontSize: fontSize.title, fontWeight: '700' },
  role: { color: colors.textMuted, fontSize: fontSize.caption },
  card: { padding: space.s3, borderRadius: radius.lg, backgroundColor: colors.surfaceAlt, gap: 4 },
  actions: { flexDirection: 'row', gap: space.s3, marginTop: space.s3 },
  back: { paddingVertical: 8, paddingHorizontal: 12 },
  backText: { color: colors.accent, fontSize: fontSize.body },
  stop: { paddingVertical: 8, paddingHorizontal: 12 },
  stopText: { color: colors.fail, fontSize: fontSize.body },
  error: { color: colors.fail, fontSize: fontSize.caption },
});
