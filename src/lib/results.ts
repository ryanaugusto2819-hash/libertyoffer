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

/** Moeda com mais lançamentos; sem lançamentos, a moeda da oferta. */
export function mainCurrency(rows: { currency: string }[], fallback = 'BRL'): string {
  const count = new Map<string, number>();
  for (const r of rows) count.set(r.currency, (count.get(r.currency) ?? 0) + 1);
  const top = [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallback;
  return (currencies as readonly string[]).includes(top) ? top : 'BRL';
}

export type MetricKey = 'spend' | 'revenue' | 'orders' | 'conversion' | 'cpl' | 'roi';
/** null quando não dá para calcular (sem lançamentos ou sem leads), para não mostrar um zero falso. */
export function metricValue(rows: FinancialRow[], currency: string, key: MetricKey): number | null {
  const m = financialMetrics(rows, currency);
  if (!m.count || ((key === 'conversion' || key === 'cpl') && !m.leads) || (key === 'roi' && !m.investment)) return null;
  return m[key];
}
