import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Check, Pin, PinOff, RefreshCw, Send, ChevronDown, ChevronRight } from 'lucide-react-native';
import { Text } from './Typography';
import { useTheme, useThemedStyles } from '../theme/theme-context';
import { fontSize, radius, space, type ThemeColors } from '../theme/tokens';
import { cardCalls, useProjectCard, type CardNode } from '../session/project-cards';
import type { TurnView } from '../session/turns';

export function ProjectCards({ turn }: { turn: TurnView }) {
  return (
    <>
      {cardCalls(turn).map((ref) => (
        <Card key={ref.uiId + ':' + ref.revision} {...ref} />
      ))}
    </>
  );
}

function Choices({
  node,
  selected,
  locked,
  change,
}: {
  node: CardNode;
  selected: string[];
  locked: boolean;
  change: (selected: string[]) => void;
}) {
  const s = useThemedStyles(styles);
  const { colors: c } = useTheme();
  const [filter, search] = useState('');
  const [closed, collapse] = useState(new Set<string>());
  const rows = node.items ?? [],
    checked = new Set(selected);
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    if (![row.label, row.detail].join(' ').toLowerCase().includes(filter.trim().toLowerCase())) continue;
    const name =
      node.groupBy === 'folder'
        ? row.label.replaceAll('\\', '/').split('/').slice(0, -1).join('/')
        : node.groupBy === 'detail'
          ? (row.detail ?? '')
          : '';
    const group = groups.get(name) ?? [];
    group.push(row);
    groups.set(name, group);
  }
  return (
    <View style={s.group}>
      <View style={s.row}>
        <Text style={[s.title, s.fill]}>{node.title || node.id}</Text>
        <Text style={s.hint}>
          已选 {checked.size} / {rows.length}
        </Text>
      </View>
      {rows.length > 6 && (
        <TextInput
          accessibilityLabel="筛选选项"
          placeholder="筛选选项"
          placeholderTextColor={c.textMuted}
          style={s.input}
          value={filter}
          onChangeText={search}
        />
      )}
      {!groups.size && <Text style={s.hint}>{rows.length ? '没有匹配的选项' : '暂无选项'}</Text>}
      {[...groups].map(([name, items]) => {
        const Arrow = closed.has(name) ? ChevronRight : ChevronDown;
        return (
          <View key={name}>
            {!!name && (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: !closed.has(name) }}
                style={s.choice}
                onPress={() => {
                  const next = new Set(closed);
                  if (next.has(name)) next.delete(name);
                  else next.add(name);
                  collapse(next);
                }}
              >
                <Arrow size={16} color={c.textSecondary} />
                <Text style={[s.hint, s.fill]}>{name}</Text>
              </Pressable>
            )}
            {!closed.has(name) &&
              items.map((item) => {
                const on = checked.has(item.id);
                return (
                  <Pressable
                    key={item.id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on, disabled: locked }}
                    disabled={locked}
                    onPress={() => change(on ? selected.filter((x) => x !== item.id) : [...selected, item.id])}
                    style={({ pressed }) => [s.choice, on && s.selected, pressed && s.pressed]}
                  >
                    <View style={[s.tick, on && s.solid]}>{on && <Check color={c.textInverse} size={15} />}</View>
                    <Text style={[s.text, s.fill]}>{item.label}</Text>
                    {(item.detail != null || item.value != null) && item.detail !== name && (
                      <Text style={s.hint}>{item.detail ?? item.value}</Text>
                    )}
                  </Pressable>
                );
              })}
          </View>
        );
      })}
    </View>
  );
}

function Card(ref: Parameters<typeof useProjectCard>[0]) {
  const { card, locked, busy, error, notice, available, edit, press, reload, pin } = useProjectCard(ref);
  const s = useThemedStyles(styles);
  const { colors: c } = useTheme();
  const PinIcon = card?.pinned ? PinOff : Pin;
  function render(n: CardNode, path: number[]): React.ReactElement {
    const key = path.join('.'),
      field = n.id ?? '',
      value = card?.values[field];
    const rows = n.items ?? [],
      max = rows.reduce((m, r) => Math.max(m, Math.abs(r.value ?? 0)), 1);
    if (n.type === 'button')
      return (
        <Pressable
          key={key}
          accessibilityRole="button"
          disabled={locked}
          style={({ pressed }) => [s.button, s.solid, locked && s.disabled, pressed && s.pressed]}
          onPress={() => press(n, path)}
        >
          {n.action === 'submit' && <Send size={15} color={c.textInverse} />}
          <Text style={s.buttonText}>{n.title}</Text>
        </Pressable>
      );
    return (
      <View key={key} style={[s.group, n.type === 'metric' && s.metric]}>
        {n.type !== 'checklist' && !!n.title && <Text style={s.title}>{n.title}</Text>}
        {!!n.text && (
          <Text selectable style={n.type === 'metric' ? s.number : s.text}>
            {n.text}
          </Text>
        )}
        {n.type === 'input' && (
          <TextInput
            editable={!locked}
            accessibilityLabel={n.title || field}
            multiline
            style={s.input}
            placeholder={n.placeholder}
            placeholderTextColor={c.textMuted}
            value={typeof value === 'string' ? value : ''}
            onChangeText={(text) => edit(field, text)}
          />
        )}
        {n.type === 'checklist' ? (
          <Choices
            node={n}
            selected={Array.isArray(value) ? value : []}
            locked={locked}
            change={(items) => edit(field, items)}
          />
        ) : (
          rows.map((item) => (
            <View key={item.id} style={s.group}>
              <View style={s.row}>
                <Text style={[s.text, s.fill]}>{item.label}</Text>
                <Text style={s.hint}>{[item.detail, item.value].filter((v) => v != null).join(' · ')}</Text>
              </View>
              {n.type === 'bars' && (
                <View style={s.track}>
                  <View style={[s.bar, { width: `${(Math.abs(item.value ?? 0) * 100) / max}%` }]} />
                </View>
              )}
            </View>
          ))
        )}
        {n.children && (
          <View style={n.type === 'row' ? s.wrap : s.group}>
            {n.children.map((child, i) => (
              <View key={i} style={n.type === 'row' ? s.cell : undefined}>
                {render(child, [...path, i])}
              </View>
            ))}
          </View>
        )}
      </View>
    );
  }
  return (
    <View style={s.card}>
      <View style={s.row}>
        <Text style={[s.hint, s.fill]}>{busy ? '正在处理…' : card?.pinned ? '已固定到项目页面' : '项目卡片'}</Text>
        {card && !card.stale && (
          <Pressable
            accessibilityRole="button"
            disabled={locked}
            accessibilityLabel={card.pinned ? '取消固定' : '固定到项目页面'}
            style={s.icon}
            onPress={pin}
          >
            <PinIcon color={c.textSecondary} size={17} />
          </Pressable>
        )}
        {available && (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            style={s.icon}
            accessibilityLabel="刷新卡片"
            onPress={reload}
          >
            <RefreshCw color={c.textSecondary} size={16} />
          </Pressable>
        )}
      </View>
      {card ? (
        render(card.root, [])
      ) : (
        <Text selectable style={s.text}>
          {ref.fallback}
        </Text>
      )}
      {!!card?.receipt && (
        <Text selectable style={s.text}>
          {card.receipt}
        </Text>
      )}
      {!!notice && (
        <Text accessibilityLiveRegion="polite" style={s.hint}>
          {notice}
        </Text>
      )}
      {!available && <Text style={s.hint}>连接支持交互卡片的新版桌面端后可操作</Text>}
      {(!!error || card?.stale) && (
        <Text selectable style={s.error}>
          {error || '卡片已失效，请查看最新消息'}
        </Text>
      )}
    </View>
  );
}
const styles = (c: ThemeColors) =>
  StyleSheet.create({
    card: {
      backgroundColor: c.surfaceAlt,
      paddingHorizontal: space.s3,
      paddingBottom: space.s3,
      marginVertical: space.s2,
      borderRadius: radius.lg,
      gap: space.s2,
    },
    group: { gap: space.s2 },
    row: { flexDirection: 'row', alignItems: 'center', gap: space.s2 },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s2 },
    cell: { flexGrow: 1, flexBasis: 124 },
    fill: { flex: 1, minWidth: 0 },
    icon: { padding: space.s3 },
    title: { color: c.textPrimary, fontSize: fontSize.base, fontWeight: '600' },
    text: { color: c.textPrimary, fontSize: fontSize.body, lineHeight: 21 },
    hint: { color: c.textSecondary, fontSize: fontSize.sm, flexShrink: 1 },
    input: {
      color: c.textPrimary,
      backgroundColor: c.content,
      fontSize: fontSize.body,
      padding: space.s3,
      borderRadius: radius.lg,
      minHeight: 44,
    },
    choice: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s2,
      padding: space.s2,
      minHeight: 44,
      borderRadius: radius.lg,
    },
    selected: { backgroundColor: c.content },
    tick: {
      backgroundColor: c.surfaceHover,
      width: 20,
      height: 20,
      borderRadius: radius.lg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    solid: { backgroundColor: c.accent },
    button: {
      padding: space.s3,
      minHeight: 44,
      borderRadius: radius.lg,
      alignItems: 'center',
      justifyContent: 'center',
      flexDirection: 'row',
      gap: space.s2,
    },
    buttonText: { color: c.textInverse, fontSize: fontSize.body, fontWeight: '600', flexShrink: 1 },
    pressed: { opacity: 0.75 },
    disabled: { opacity: 0.55 },
    metric: { backgroundColor: c.content, padding: space.s3, borderRadius: radius.lg },
    number: { fontSize: fontSize.xl, fontWeight: '600', color: c.textPrimary },
    track: { backgroundColor: c.content, borderRadius: radius.full },
    bar: { height: 5, backgroundColor: c.chartSeries, borderRadius: radius.full },
    error: { color: c.danger, fontSize: fontSize.sm },
  });
