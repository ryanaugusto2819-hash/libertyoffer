import { describe, expect, it } from 'vitest';
import { isStale, refreshRange, toReais } from './metric-refresh';

describe('atualização das métricas', () => {
  it('refaz desde a véspera da última importação, no dia do Brasil', () => {
    expect(refreshRange('2026-12-17T18:31:32Z', new Date('2026-12-22T00:30:00Z'))).toEqual({ de: '2026-12-16', ate: '2026-12-21' });
  });
  it('limita a 30 dias', () => {
    expect(refreshRange(null, new Date('2026-12-21T15:00:00Z'))).toEqual({ de: '2026-11-22', ate: '2026-12-21' });
    expect(refreshRange('2026-01-01T00:00:00Z', new Date('2026-12-21T15:00:00Z')).de).toBe('2026-11-22');
  });
  it('converte o câmbio para reais por unidade e ignora valores ruins', () => {
    expect(toReais({ MXN: 4, EUR: 0, BRL: 1 }, ['BRL', 'MXN', 'EUR', 'USD'])).toEqual({ MXN: 0.25 });
  });
  it('libera o botão quando o pedido ficou sem resposta', () => {
    const now = Date.parse('2026-12-21T12:00:00Z');
    expect(isStale({ status: 'aguardando', created_at: '2026-12-21T11:29:00Z' }, now)).toBe(true);
    expect(isStale({ status: 'aguardando', created_at: '2026-12-21T11:45:00Z' }, now)).toBe(false);
    expect(isStale({ status: 'concluida', created_at: '2026-12-20T11:45:00Z' }, now)).toBe(false);
  });
});
