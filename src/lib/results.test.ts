import { describe, it, expect } from 'vitest';
import { changePeriod, chosenRange, inRange, localDay, mainCurrency, metricValue, periodRange } from './results';
import { adStatuses, markCovered, toggleStage } from './operations-schemas';

const row = { currency: 'MXN', ad_spend: 100, revenue: 400, orders: 5, leads: 20, product_cost: 0, delivery_cost: 0, payment_fees: 0, other_cost: 0 };
describe('Resultados do dashboard', () => {
  const night = new Date(2026, 11, 1, 22, 30);
  it('usa o dia local, mesmo à noite', () => expect(localDay(night)).toBe('2026-12-01'));
  it('calcula os períodos incluindo hoje e atravessando o mês', () => {
    expect(periodRange('yesterday', night)).toEqual({ from: '2026-11-30', to: '2026-11-30' });
    expect(periodRange('7d', night)).toEqual({ from: '2026-11-25', to: '2026-12-01' });
    expect(periodRange('month', night)).toEqual({ from: '2026-12-01', to: '2026-12-01' });
  });
  it('escolher datas parte do período que estava na tela', () => {
    const week = { period: '7d' as const, from: '', to: '' };
    expect(changePeriod(week, 'custom', night)).toEqual({ period: 'custom', from: '2026-11-25', to: '2026-12-01' });
    expect(changePeriod({ ...week, period: 'all' }, 'custom', night)).toEqual({ period: 'custom', from: '', to: '2026-12-01' });
    expect(chosenRange({ period: 'custom', from: '2026-11-10', to: '' }, night)).toEqual({ from: '2026-11-10', to: '' });
  });
  it('o período inclui o primeiro e o último dia', () => {
    const r = { from: '2026-12-01', to: '2026-12-02' };
    expect(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'].map((d) => inRange(d, r))).toEqual([false, true, true, false]);
    expect(inRange('2020-01-01', { from: '', to: '' })).toBe(true);
  });
  it('taxa de conversão é vendas dividido por leads, somando antes de dividir', () => {
    expect(metricValue([row], 'MXN', 'conversion')).toBe(25);
    expect(metricValue([row, { ...row, orders: 0, leads: 80 }], 'MXN', 'conversion')).toBe(5);
    expect(metricValue([row, { ...row, orders: 0, leads: 80 }], 'MXN', 'cpl')).toBe(2);
  });
  it('sem leads não inventa zero', () => {
    expect(metricValue([{ ...row, leads: 0 }], 'MXN', 'conversion')).toBeNull();
    expect(metricValue([{ ...row, leads: 0 }], 'MXN', 'cpl')).toBeNull();
    expect(metricValue([row], 'BRL', 'spend')).toBeNull();
  });
  it('ROI é faturamento dividido pelo investimento, e vazio sem investimento', () => {
    expect(metricValue([row], 'MXN', 'roi')).toBe(4);
    expect(metricValue([{ ...row, ad_spend: 800 }], 'MXN', 'roi')).toBe(0.5);
    expect(metricValue([{ ...row, ad_spend: 0 }], 'MXN', 'roi')).toBeNull();
  });
  it('lucro e ticket médio ficam vazios quando falta o dado', () => {
    expect(metricValue([row], 'MXN', 'profit')).toBe(row.revenue - row.ad_spend);
    expect(metricValue([row], 'MXN', 'ticket')).toBe(row.revenue / row.orders);
    expect(metricValue([{ ...row, ad_spend: 0 }], 'MXN', 'profit')).toBeNull();
    expect(metricValue([{ ...row, orders: 0 }], 'MXN', 'ticket')).toBeNull();
    expect(metricValue([row, { ...row, ad_spend: 0, covered: false }], 'MXN', 'profit')).toBe(row.revenue - row.ad_spend);
  });
  it('custos ignoram vendas de anúncios sem gasto importado', () => {
    const base = { ...row, ad_spend: 0, revenue: 0, orders: 0, leads: 0 };
    const rows = markCovered([{ ...base, currency: 'BRL', ad_spend: 100, impressions: 2000, video_3s: 1000, video_p75: 250, source: 'meta', external_id: 'a', conversion_currency: 'MXN', conversion_rate: 4 },
      { ...base, revenue: 2000, orders: 2, leads: 20, source: 'leona', external_id: 'a', conversion_currency: 'BRL', conversion_rate: 0.25 },
      { ...base, revenue: 4000, orders: 8, leads: 80, source: 'leona', external_id: 'b', conversion_currency: 'BRL', conversion_rate: 0.25 }], new Set(['a']));
    const v = (k: Parameters<typeof metricValue>[2], c = 'BRL') => metricValue(rows, c, k);
    expect([v('orders'), v('revenue'), v('conversion')]).toEqual([10, 1500, 10]);
    expect([v('cpa'), v('cpl'), v('roi')]).toEqual([50, 5, 5]);
    expect([v('cpm'), v('hook'), v('body')]).toEqual([50, 50, 25]);
    expect([v('cpa', 'MXN'), v('roi', 'MXN')]).toEqual([200, 5]);
    expect(mainCurrency(rows)).toBe('BRL');
  });
  it('um anúncio pode ter mais de um status', () => {
    const paused = [{ status: 'CAMPAIGN_PAUSED' }];
    expect(adStatuses(['Validado'], [...paused, { status: 'ACTIVE' }])).toEqual(['Ativo', 'Validado']);
    expect(adStatuses(['Ativo', 'Validado'], paused)).toEqual(['Pausado', 'Validado']);
    expect(adStatuses(['Ativo', 'Testando'], [{ status: '' }])).toEqual(['Ativo', 'Testando']);
    expect(toggleStage(['Validado'], 'Testando')).toEqual(['Validado', 'Testando']);
    expect(toggleStage(['Ativo', 'Validado'], 'Pausado')).toEqual(['Pausado', 'Validado']);
    expect(toggleStage(['Validado'], 'Validado')).toEqual([]);
  });
  it('escolhe a moeda mais usada ou a da oferta', () => {
    expect(mainCurrency([row, row, { currency: 'BRL' }])).toBe('MXN');
    expect(mainCurrency([], 'MXN')).toBe('MXN');
  });
});
