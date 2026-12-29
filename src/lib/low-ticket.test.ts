import { describe, expect, it } from 'vitest';
import { LT_DEFAULT, operationOfProduct, pickKeywords, waitReason, type LtKeyword } from './low-ticket';
const now = new Date('2026-12-29T15:00:00Z');
const k = (id: string, o: Partial<LtKeyword> = {}): LtKeyword => ({ id, term: id, country: 'BR', source: 'basica', months: [], active: true, note: '', searches: 0, ads_seen: 0, ads_whatsapp: 0, pages_new: 0, offers_found: 0, last_search_at: null, created_at: '', ...o });
const pick = (all: LtKeyword[], o = {}) => pickKeywords(all, { paises: ['BR', 'MX'], fontes: ['basica', 'inteligente'], limite: 4, now, diaria: true, ...o }).map(x => x.id);
describe('spy de low ticket', () => {
  it('separa a operação pelo tipo do produto', () => { expect(operationOfProduct('physical')).toBe('nutra'); expect(operationOfProduct('digital')).toBe('low_ticket'); });
  it('divide a rodada entre os países', () => expect(pick([k('a'), k('b'), k('c'), k('x', { country: 'MX' }), k('y', { country: 'MX' }), k('z', { country: 'MX' })]).length).toBe(4));
  it('usa sazonal só no mês dela e com prioridade', () => {
    expect(pick([k('pascoa', { months: [3, 4] })])).toEqual([]);
    expect(pick([k('a'), k('natal', { months: [12] })], { limite: 1 })).toEqual(['natal']);
  });
  it('põe a que mais rende na frente e descansa a que não rende', () => {
    const old = '2026-12-25T00:00:00Z';
    expect(pick([k('nova'), k('fraca', { searches: 3, last_search_at: old }), k('boa', { searches: 2, offers_found: 4, last_search_at: old })])).toEqual(['boa', 'nova']);
  });
  it('não repete no mesmo dia na busca diária, mas repete na manual', () => {
    const all = [k('a', { searches: 1, last_search_at: '2026-12-29T10:00:00Z' })];
    expect(pick(all)).toEqual([]); expect(pick(all, { diaria: false })).toEqual(['a']);
  });
  it('espaça as buscas e evita a meia-noite de Brasília', () => {
    const at = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
    expect(waitReason(LT_DEFAULT, [at(1), at(4)], now)).toBe('');
    expect(waitReason(LT_DEFAULT, [at(1), at(2)], now)).toContain('2 palavras a cada 3 h');
    expect(waitReason(LT_DEFAULT, [], new Date('2026-12-30T02:30:00Z'))).toContain('meia-noite');
    expect(waitReason(LT_DEFAULT, [], new Date('2026-12-30T04:00:00Z'))).toBe('');
  });
  it('respeita pausa, país e tipo', () => expect(pick([k('p', { active: false }), k('mx', { country: 'MX' }), k('i', { source: 'inteligente' })], { paises: ['BR'], fontes: ['basica'] })).toEqual([]));
});
