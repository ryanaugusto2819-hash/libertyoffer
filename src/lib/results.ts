// Regras puras dos filtros de resultados do Dashboard (sem React, para testar).
import { currencies, financialMetrics, type FinancialRow } from './operations-schemas';

export type Period = 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'all' | 'custom';
export const periods: { value: Period; label: string }[] = [
  { value: 'today', label: 'Hoje' },
  { value: 'yesterday', label: 'Ontem' },
  { value: '7d', label: 'Últimos 7 dias' },
  { value: '30d', label: 'Últimos 30 dias' },
  { value: 'month', label: 'Este mês' },
  { value: 'all', label: 'Todo o período' },
  { value: 'custom', label: 'Escolher datas' },
];

/** Data no fuso de quem usa. toISOString() daria o dia seguinte depois das 21h no Brasil. */
export function localDay(now = new Date(), offset = 0): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function periodRange(period: Exclude<Period, 'custom'>, now = new Date()): { from: string; to: string } {
  const today = localDay(now);
  switch (period) {
    case 'today': return { from: today, to: today };
    case 'yesterday': return { from: localDay(now, -1), to: localDay(now, -1) };
    case '7d': return { from: localDay(now, -6), to: today };
    case '30d': return { from: localDay(now, -29), to: today };
    case 'month': return { from: `${today.slice(0, 8)}01`, to: today };
    case 'all': return { from: '', to: '' };
  }
}

export type PeriodChoice = { period: Period; from: string; to: string };
export const chosenRange = (c: PeriodChoice, now = new Date()) => c.period === 'custom' ? { from: c.from, to: c.to } : periodRange(c.period, now);
/** Ao passar para "Escolher datas", começa pelas datas que já estavam na tela. */
export function changePeriod(c: PeriodChoice, period: Period, now = new Date()): PeriodChoice {
  if (period !== 'custom') return { period, from: '', to: '' };
  const { from, to } = chosenRange(c, now);
  return { period, from, to: to || localDay(now) };
}
export const inRange = (date: string, { from, to }: { from: string; to: string }) => (!from || date >= from) && (!to || date <= to);

/** Moeda em que dá para somar mais lançamentos (contando os que têm câmbio); empate vai para o real. */
export function mainCurrency(rows: { currency: string; conversion_currency?: string | null }[], fallback = 'BRL'): string {
  const count = (c: string) => rows.filter((r) => r.currency === c || r.conversion_currency === c).length;
  const best = [...currencies].sort((a, b) => count(b) - count(a))[0]!;
  return rows.length ? (count(best) ? best : 'BRL') : (currencies as readonly string[]).includes(fallback) ? fallback : 'BRL';
}

export type MetricKey = 'spend' | 'revenue' | 'orders' | 'conversion' | 'cpl' | 'cpa' | 'roi' | 'cpm' | 'hook' | 'body' | 'profit' | 'ticket';
export const percentMetrics: ReadonlySet<MetricKey> = new Set<MetricKey>(['conversion', 'hook', 'body']);
/** null quando falta o dado para calcular, para não mostrar um zero falso. */
export function metricValue(rows: FinancialRow[], currency: string, key: MetricKey): number | null {
  const m = financialMetrics(rows, currency);
  const has: Record<MetricKey, unknown> = { spend: m.count, revenue: m.count, orders: m.count, conversion: m.leads, cpl: m.knownLeads && m.spend, cpa: m.knownOrders && m.spend, roi: m.knownInvestment, cpm: m.impressions, hook: m.videoImpressions, body: m.videoPlays, profit: m.knownInvestment, ticket: m.orders };
  // ROI em múltiplo: faturamento ÷ investimento. 1x = empatou.
  return has[key] ? (key === 'roi' ? m.roi_x : key === 'ticket' ? m.revenue / m.orders : m[key]) : null;
}
