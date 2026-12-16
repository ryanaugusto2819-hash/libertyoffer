import { describe, it, expect } from 'vitest';
import { localDay, mainCurrency, metricValue, periodRange } from './results';

const row = { currency: 'MXN', ad_spend: 100, revenue: 400, orders: 5, leads: 20, product_cost: 0, delivery_cost: 0, payment_fees: 0, other_cost: 0 };
describe('Resultados do dashboard', () => {
  const night = new Date(2026, 11, 1, 22, 30);
  it('usa o dia local, mesmo à noite', () => expect(localDay(night)).toBe('2026-12-01'));
  it('calcula os períodos incluindo hoje e atravessando o mês', () => {
    expect(periodRange('yesterday', night)).toEqual({ from: '2026-11-30', to: '2026-11-30' });
    expect(periodRange('7d', night)).toEqual({ from: '2026-11-25', to: '2026-12-01' });
    expect(periodRange('month', night)).toEqual({ from: '2026-12-01', to: '2026-12-01' });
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
  it('ROI é lucro dividido pelo investimento, e vazio sem investimento', () => {
    expect(metricValue([row], 'MXN', 'roi')).toBe(300);
    expect(metricValue([{ ...row, ad_spend: 800 }], 'MXN', 'roi')).toBe(-50);
    expect(metricValue([{ ...row, ad_spend: 0 }], 'MXN', 'roi')).toBeNull();
  });
  it('escolhe a moeda mais usada ou a da oferta', () => {
    expect(mainCurrency([row, row, { currency: 'BRL' }])).toBe('MXN');
    expect(mainCurrency([], 'MXN')).toBe('MXN');
  });
});
