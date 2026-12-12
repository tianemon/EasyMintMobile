import { z } from 'zod';

const rowSchema = z.object({
  label: z.string().min(1).max(32),
  unit: z.enum(['money', 'usedPercent', 'remainingPercent', 'remainingCount', 'unlimited']),
  value: z.string().max(32).regex(/^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/iu).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/u).optional(),
  resetAt: z.string().refine(date => Number.isFinite(Date.parse(date))).optional(),
  windowSeconds: z.number().positive().optional(),
}).strict().refine(row => row.unit === 'unlimited' || (row.value !== undefined && Number.isFinite(Number(row.value))));
const usageSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), rows: z.array(rowSchema).min(1).max(24), updatedAt: z.number().nonnegative() }).strict(),
  z.object({ ok: z.literal(false), reason: z.enum(['unsupported', 'auth', 'rateLimit', 'unavailable', 'invalid', 'changed']) }).strict(),
]);

export type MobileAccountUsage = z.infer<typeof usageSchema>;
type UsageRow = z.infer<typeof rowSchema>;
export function parseAccountUsage(value: unknown): MobileAccountUsage {
  const parsed = usageSchema.safeParse(value);
  return parsed.success ? parsed.data : { ok: false, reason: 'invalid' };
}

const labels: Record<string, string> = {
  balance: '账户余额', cash: '现金余额', voucher: '赠送余额', credit: '授信余额', owed: '欠费金额',
  recharge: '充值余额', baseBalance: '基础余额', fiveHour: '5 小时额度', weekly: '每周额度', monthly: '每月额度',
  monthlyTools: '每月工具额度', quota: '套餐额度', keyRemaining: '密钥剩余额度', usage: '累计用量',
  dailyUsage: '今日用量', weeklyUsage: '本周用量', monthlyUsage: '本月用量', premium: '高级请求',
  chat: '对话配额', completions: '补全配额',
};
export function usageLabel(row: UsageRow) {
  if (row.label === 'quota' && row.windowSeconds) {
    const hours = row.windowSeconds / 3600;
    if (Number.isSafeInteger(hours) && hours > 0) return hours % 24 === 0 ? `${hours / 24} 天额度` : `${hours} 小时额度`;
  }
  return Object.hasOwn(labels, row.label) ? labels[row.label] : '额度';
}
export function formatUsageRow(row: UsageRow) {
  switch (row.unit) {
    case 'unlimited': return '未设上限';
    case 'usedPercent': return `已用 ${row.value}%`;
    case 'remainingPercent': return `剩余 ${row.value}%`;
    case 'remainingCount': return `剩余 ${row.value}`;
    case 'money': return row.currency ? `${row.value} ${row.currency}` : row.value;
  }
}
